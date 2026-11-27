import { DataSource, Repository } from "typeorm";
import { InitService } from "./init.service";
import { Institute } from "./institute/Institute.entity";
import { CREATE_EXPORT_ENDPOINT_NAME_INDEX } from './workflow/export/export-endpoint-index';

type InitRepositories = ConstructorParameters<typeof InitService> extends [DataSource, ...infer Repositories]
    ? Repositories
    : never;

function createRepository() {
    return {
        save: jest.fn(async (value) => value),
    } as unknown as Repository<unknown>;
}

function createRepositories() {
    return Array.from({ length: 18 }, createRepository) as InitRepositories;
}

function createService(dataSourceOverrides: Partial<DataSource> = {}) {
    let nextInstituteId = 1;
    const saveInstitute = jest.fn(async (value: Institute) => ({ ...value, id: nextInstituteId++ }));
    const getTreeRepository = jest.fn().mockReturnValue({ save: saveInstitute });
    const dataSource = {
        migrations: [{ name: "InitialMigration", timestamp: 1 }],
        synchronize: jest.fn().mockResolvedValue(undefined),
        query: jest.fn().mockResolvedValue(undefined),
        runMigrations: jest.fn().mockResolvedValue([{ name: "InitialMigration" }]),
        transaction: jest.fn(async (run) => run({ getTreeRepository })),
        ...dataSourceOverrides,
    } as unknown as DataSource;

    return {
        dataSource,
        service: new InitService(dataSource, ...createRepositories()),
        saveInstitute,
    };
}

describe("InitService", () => {
    beforeEach(() => {
        jest.spyOn(console, "log").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("marks migrations as executed after synchronizing the schema", async () => {
        const { dataSource, service } = createService();

        await service.init();

        expect(dataSource.synchronize).toHaveBeenCalledWith(true);
        expect(dataSource.runMigrations).toHaveBeenCalledWith({ fake: true, transaction: "all" });
        expect(dataSource.query).toHaveBeenCalledWith(CREATE_EXPORT_ENDPOINT_NAME_INDEX);
        expect((dataSource.query as jest.Mock).mock.invocationCallOrder[0])
            .toBeLessThan((dataSource.runMigrations as jest.Mock).mock.invocationCallOrder[0]);
        expect((dataSource.synchronize as jest.Mock).mock.invocationCallOrder[0])
            .toBeLessThan((dataSource.runMigrations as jest.Mock).mock.invocationCallOrder[0]);
    });

    it("fails when no migrations were loaded", async () => {
        const { dataSource, service } = createService({ migrations: [] });

        await expect(service.init()).rejects.toThrow("No migrations were loaded");

        expect(dataSource.runMigrations).not.toHaveBeenCalled();
    });

    it("seeds the OVGU institute hierarchy and aliases", async () => {
        const { dataSource, service, saveInstitute } = createService();

        await service.addInst();

        expect(dataSource.transaction).toHaveBeenCalledTimes(1);
        expect(saveInstitute).toHaveBeenCalledTimes(79);
        const institutes = saveInstitute.mock.calls.map(([institute]) => institute);
        const university = institutes[0];
        const medicine = institutes.find(institute => institute.short_label === "FME");
        const library = institutes.find(institute => institute.short_label === "UB");
        const computerScience = institutes.find(institute => institute.short_label === "FIN");
        const iks = institutes.find(institute => institute.short_label === "FIN-IKS");
        const humanities = institutes.find(institute => institute.short_label === "FHW");

        expect(university).toMatchObject({ label: "Otto-von-Guericke-Universität Magdeburg", short_label: "OVGU" });
        expect(university.super_institute).toBeUndefined();
        expect(university.aliases).toContainEqual({ alias: "otto-von-guericke-university" });
        expect(medicine.super_institute).toMatchObject({ id: 1, short_label: "OVGU" });
        expect(medicine.aliases).toContainEqual({ alias: "urolog" });
        expect(medicine.aliases.filter(({ alias }) => alias === "medicine")).toHaveLength(1);
        expect(library.super_institute).toMatchObject({
            short_label: "ZE",
            super_institute: { short_label: "OVGU ohne FME" },
        });
        expect(computerScience.aliases).toContainEqual({ alias: "faculty of computer science" });
        expect(iks).toMatchObject({ super_institute: { short_label: "FIN" } });
        expect(iks.aliases).toContainEqual({ alias: "artificial intelligence lab" });
        expect(humanities.aliases).toContainEqual({ alias: "humanities" });
    });
});
