import { HttpException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { firstValueFrom } from 'rxjs';
import { DataSource, EntityManager, getMetadataArgsStorage, ILike, Repository } from 'typeorm';

import {  ApiErrorCode  } from '@output/interfaces';
import { InstituteService } from './institute.service';
import { Institute } from './Institute.entity';
import { AuthorPublication } from '../publication/relations/AuthorPublication.entity';
import { Author } from '../author/Author.entity';
import { AliasInstitute } from './AliasInstitute.entity';
import { AppConfigService } from '../config/app-config.service';
import { AliasLookupService } from '../common/alias-lookup.service';
import { EditLockOwnerStore } from '../common/edit-lock';

class MetadataDataSource extends DataSource {
    async prepare(): Promise<void> { await this.buildMetadatas(); }
}

describe('InstituteService', () => {
    let service: InstituteService;
    let repository: jest.Mocked<Partial<Repository<Institute>>>;
    let manager: { getTreeRepository: jest.Mock };
    let pubAutRepository: jest.Mocked<Partial<Repository<AuthorPublication>>>;
    let authorRepository: jest.Mocked<Partial<Repository<Author>>>;
    let aliasRepository: jest.Mocked<Partial<Repository<AliasInstitute>>>;
    let configService: { get: jest.Mock };
    let dataSource: { transaction: jest.Mock; query: jest.Mock };

    beforeEach(async () => {
        EditLockOwnerStore.clear();
        repository = {
            find: jest.fn(),
            findOne: jest.fn(),
            save: jest.fn(),
            update: jest.fn(),
            delete: jest.fn(),
        };
        manager = {
            getTreeRepository: jest.fn().mockReturnValue(repository),
        };
        pubAutRepository = {
            save: jest.fn(),
        };
        authorRepository = {
            save: jest.fn(),
        };
        aliasRepository = {
            createQueryBuilder: jest.fn(),
            delete: jest.fn(),
            save: jest.fn(),
        };
        configService = {
            get: jest.fn(),
        };
        dataSource = {
            query: jest.fn(),
            transaction: jest.fn().mockImplementation(async (cb) => {
                const managerMock = {
                    save: jest.fn().mockImplementation(async (entity, obj) => {
                        if (entity && obj) {
                             if (entity === AuthorPublication) return pubAutRepository.save(obj);
                             if (entity === Author) return authorRepository.save(obj);
                             if (entity === AliasInstitute) return aliasRepository.save(obj);
                             return repository.save(obj);
                        }
                        return repository.save(entity);
                    }),
                    delete: jest.fn().mockImplementation(async (entity, criteria) => {
                        if (criteria) {
                             if (entity === AliasInstitute) return aliasRepository.delete(criteria);
                             return repository.delete(criteria);
                        }
                        return repository.delete(entity);
                    }),
                    getRepository: jest.fn().mockImplementation((entity) => {
                        if (entity === AuthorPublication) return pubAutRepository;
                        if (entity === Author) return authorRepository;
                        if (entity === AliasInstitute) return aliasRepository;
                        return repository;
                    }),
                    getTreeRepository: jest.fn().mockReturnValue(repository),
                };
                return cb(managerMock);
            }),
        };

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                InstituteService,
                { provide: EntityManager, useValue: manager },
                { provide: getRepositoryToken(AuthorPublication), useValue: pubAutRepository },
                { provide: getRepositoryToken(Author), useValue: authorRepository },
                { provide: getRepositoryToken(AliasInstitute), useValue: aliasRepository },
                AliasLookupService,
                { provide: AppConfigService, useValue: configService },
                { provide: DataSource, useValue: dataSource },
            ],
        }).compile();

        service = module.get(InstituteService);
    });

    describe('affiliation lookup', () => {
        let source: MetadataDataSource;

        beforeAll(async () => {
            source = new MetadataDataSource({
                type: 'postgres',
                entities: getMetadataArgsStorage().tables.map(table => table.target as Function),
            });
            await source.prepare();
        });

        it('ranks matching aliases by ancestor count, alias length, then institute ID', async () => {
            const institute = { id: 42, label: 'Institut III' };
            const query = source.createQueryBuilder(AliasInstitute, 'alias');
            aliasRepository.createQueryBuilder.mockReturnValue(query);
            jest.spyOn(query, 'getOne').mockResolvedValue({ alias: 'Institut III', element: institute });

            await expect(firstValueFrom(service.findOrSave('Institut III, Fakultät B'))).resolves.toBe(institute);

            const [sql, params] = query.getQueryAndParameters();
            expect(sql).toContain(`WHERE $1 ILIKE CONCAT('%', "alias"."alias", '%')`);
            expect(sql).toContain('SELECT COUNT(*) FROM "institute_closure" "hierarchy" WHERE "hierarchy"."id_descendant" = "element"."id" AND "hierarchy"."id_ancestor" <> "element"."id"');
            expect(sql).toContain('ORDER BY "institute_depth" DESC, CHAR_LENGTH("alias"."alias") DESC, "element"."id" ASC LIMIT 1');
            expect(params).toEqual(['Institut III, Fakultät B']);
            expect(repository.findOne).not.toHaveBeenCalled();
        });

        it('falls back to the complete affiliation as the label when no alias matches', async () => {
            const faculty = { id: 12, label: 'Fakultät B' };
            const query = source.createQueryBuilder(AliasInstitute, 'alias');
            aliasRepository.createQueryBuilder.mockReturnValue(query);
            jest.spyOn(query, 'getOne').mockResolvedValue(null);
            repository.findOne.mockResolvedValue(faculty);

            await expect(firstValueFrom(service.findOrSave('Fakultät B'))).resolves.toBe(faculty);
            expect(repository.findOne).toHaveBeenCalledWith({ where: { label: ILike('Fakultät B') } });
        });
    });

    it('combines institutes by merging hierarchy metadata and updating author affiliations', async () => {
        expect(manager.getTreeRepository).toHaveBeenCalledWith(Institute);

        const primary: Institute = {
            id: 31,
            label: 'Primary Institute',
            short_label: 'Primary',
            aliases: [{ id: 1, alias: 'existing', elementId: 31 } as any],
            super_institute: null,
            authors: [{ id: 501, institutes: [{ id: 31 }] as any[] } as any],
            authorPublications: [],
        } as Institute;
        const duplicateA: Institute = {
            id: 32,
            label: 'Duplicate A',
            short_label: 'Dup A',
            aliases: [{ id: 2, alias: 'dup', elementId: 32 } as any],
            super_institute: { id: 100, label: 'Parent' } as any,
            authors: [{ id: 502, institutes: [{ id: 32 }] as any[] } as any],
            authorPublications: [{ id: 601, institute: { id: 32 } }] as any,
        } as Institute;
        const duplicateB: Institute = {
            id: 33,
            label: 'Duplicate B',
            aliases: [],
            super_institute: null,
            authors: [],
            authorPublications: [],
        } as Institute;

        const byId = new Map<number, Institute>([
            [primary.id, primary],
            [duplicateA.id, duplicateA],
            [duplicateB.id, duplicateB],
        ]);

        repository.findOne.mockImplementation(async ({ where }: any) => byId.get(where.id));
        repository.save.mockImplementation(async entity => entity as Institute);
        repository.delete!.mockResolvedValue(undefined as never);
        pubAutRepository.save!.mockResolvedValue(undefined as never);
        authorRepository.save!.mockResolvedValue(undefined as never);

        const combined = await service.combine(31, [32, 33], ['alias-one']);

        expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({
            id: 31,
            label: 'Primary Institute',
            super_institute: expect.objectContaining({ id: 100 }),
            aliases: expect.arrayContaining([
                expect.objectContaining({ alias: 'existing' }),
                expect.objectContaining({ alias: 'dup' }),
                expect.objectContaining({ alias: 'alias-one', elementId: 31 }),
            ]),
        }));
        expect(combined).toEqual(expect.objectContaining({ super_institute: expect.objectContaining({ id: 100 }) }));
        expect(pubAutRepository.save).toHaveBeenCalledWith({ id: 601, institute: expect.objectContaining({ id: 31 }) });
        expect(authorRepository.save).toHaveBeenCalledWith({
            id: 502,
            institutes: expect.arrayContaining([
                expect.objectContaining({ id: 31 }),
            ]),
        });
        expect(repository.delete).toHaveBeenCalledWith([32, 33]);
    });

    it('saves aliases after the institute id is known', async () => {
        (repository.save as jest.Mock).mockImplementation(async (entities: Institute[]) =>
            entities.map((entity, index) => ({ ...entity, id: 80 + index }) as Institute),
        );
        aliasRepository.delete!.mockResolvedValue(undefined as never);
        (aliasRepository.save as jest.Mock).mockImplementation(async (entities) => entities);

        const result = await service.save([{
            label: 'Central Institute',
            aliases: [{ alias: 'Central' } as AliasInstitute],
            authorPublications: [{ publicationId: 1 } as AuthorPublication],
        } as Institute]);

        const savedInstitutesPayload = repository.save.mock.calls[0][0] as Institute[];
        expect(savedInstitutesPayload[0]).not.toHaveProperty('aliases');
        expect(savedInstitutesPayload[0]).not.toHaveProperty('authorPublications');
        expect(aliasRepository.delete).toHaveBeenCalledWith({ elementId: 80 });
        expect(aliasRepository.save).toHaveBeenCalledWith([
            expect.objectContaining({
                alias: 'Central',
                elementId: 80,
                element: expect.objectContaining({ id: 80 }),
            }),
        ]);
        expect(result[0].aliases).toEqual(expect.arrayContaining([
            expect.objectContaining({ alias: 'Central', elementId: 80 }),
        ]));
    });

    it('returns institute ids including all descendants without duplicates', async () => {
        const root = { id: 1, sub_institutes: [{ id: 2 }, { id: 3 }] } as Institute;
        const childA = { id: 2, sub_institutes: [{ id: 4 }] } as Institute;
        const childB = { id: 3, sub_institutes: [{ id: 4 }] } as Institute;
        const grandChild = { id: 4, sub_institutes: [] } as Institute;

        repository.find.mockResolvedValue([root, childA, childB, grandChild]);
        repository.findOne.mockImplementation(async ({ where }: any) => {
            if (where.id === 1) return root;
            if (where.id === 2) return childA;
            return null;
        });

        const ids = await service.findInstituteIdsIncludingSubInstitutes([1, 2]);

        expect(ids).toEqual([1, 2, 3, 4]);
    });

    it('adds reader-gated corresponding authorship net costs to the institute index', async () => {
        dataSource.query.mockResolvedValue([{
            id: 11,
            label: 'Institute',
            pub_count: 1,
            pub_count_corr: 1,
            author_count_total: 2,
            sub_inst_count: 0,
            net_costs: 150,
        }]);

        const result = await service.index(2025, true);

        expect(dataSource.query).toHaveBeenCalledTimes(1);
        const [sql, parameters] = dataSource.query.mock.calls[0];
        expect(sql).toContain('WITH direct_authors AS');
        expect(sql).toContain('publication_cost AS');
        expect(sql).toContain('corresponding_authorship AS');
        expect(sql).toContain('COALESCE(publication_cost.net_costs, 0)');
        expect(sql).toContain('/ NULLIF(corresponding_authorship.authorship_count, 0)');
        expect(sql).toContain('publication.pub_date BETWEEN $1 AND $2');
        expect(parameters).toEqual([
            new Date(Date.UTC(2025, 0, 1, 0, 0, 0, 0)),
            new Date(Date.UTC(2025, 11, 31, 23, 59, 59, 999)),
        ]);
        expect(result[0]).toEqual(expect.objectContaining({
            id: 11,
            label: 'Institute',
            net_costs: 150,
        }));
    });

    it('does not add the institute net cost subquery for non-reader index calls', async () => {
        dataSource.query.mockResolvedValue([]);

        await service.index(2025, false);

        const [sql] = dataSource.query.mock.calls[0];
        expect(sql).toContain('NULL::double precision AS net_costs');
        expect(sql).not.toContain('publication_cost AS');
        expect(sql).not.toContain('corresponding_authorship AS');
    });

    it('uses the missing-date definition without date parameters', async () => {
        dataSource.query.mockResolvedValue([]);

        await service.index(null, true);

        const [sql, parameters] = dataSource.query.mock.calls[0];
        expect(sql).toContain('publication.pub_date IS NULL');
        expect(sql).toContain('publication.pub_date_print IS NULL');
        expect(sql).toContain('publication.pub_date_accepted IS NULL');
        expect(sql).toContain('publication.pub_date_submitted IS NULL');
        expect(parameters).toEqual([]);
    });

    it('clears references and aliases before deleting institutes', async () => {
        repository.findOne.mockResolvedValue({
            id: 80,
            label: 'Institute',
            authorPublications: [{ authorId: 7, publicationId: 8 }] as AuthorPublication[],
            authors: [{ id: 9, institutes: [{ id: 80 }, { id: 81 }] } as Author],
        } as Institute);
        pubAutRepository.save!.mockResolvedValue(undefined as never);
        authorRepository.save!.mockResolvedValue(undefined as never);
        aliasRepository.delete!.mockResolvedValue(undefined as never);
        repository.delete!.mockResolvedValue(undefined as never);

        await service.delete([{ id: 80 } as Institute]);

        expect(pubAutRepository.save).toHaveBeenCalledWith({
            authorId: 7,
            publicationId: 8,
            institute: null,
        });
        expect(authorRepository.save).toHaveBeenCalledWith([
            expect.objectContaining({
                id: 9,
                institutes: [expect.objectContaining({ id: 81 })],
            }),
        ]);
        expect(aliasRepository.delete).toHaveBeenCalledWith({
            elementId: expect.objectContaining({ _type: 'in', _value: [80] }),
        });
        expect(repository.delete).toHaveBeenCalledWith([80]);
        expect(aliasRepository.delete.mock.invocationCallOrder[0]).toBeLessThan(repository.delete.mock.invocationCallOrder[0]);
    });

    it('wraps duplicate institute save errors in the shared API error format', async () => {
        repository.save.mockRejectedValue({
            code: '23505',
            detail: 'Key (label)=(Central) already exists.',
            constraint: 'uq_institute_label',
        });

        try {
            await service.save([{ label: 'Central' } as Institute]);
            fail('service.save should throw for duplicate institute values');
        } catch (error) {
            expect(error).toBeInstanceOf(HttpException);
            expect((error as HttpException).getResponse()).toMatchObject({
                statusCode: 409,
                code: ApiErrorCode.UNIQUE_CONSTRAINT,
                details: expect.arrayContaining([
                    expect.objectContaining({ path: 'label', code: 'unique' }),
                ]),
            });
        }
    });

    it('keeps an institute editable for the same lock owner', async () => {
        const lockedAt = new Date();

        repository.findOne
            .mockResolvedValueOnce({ id: 9, locked_at: null } as Institute)
            .mockResolvedValueOnce({ id: 9, locked_at: lockedAt } as Institute);
        repository.update!.mockResolvedValue({ affected: 1 } as any);
        configService.get.mockResolvedValue(5);

        const first = await service.one(9, true, 'alice');
        const second = await service.one(9, true, 'alice');

        expect(repository.update).toHaveBeenCalledWith(
            expect.objectContaining({ id: 9, locked_at: expect.any(Object) }),
            expect.objectContaining({ locked_at: expect.any(Date) }),
        );
        expect(first?.locked_at).toBeUndefined();
        expect(second?.locked_at).toBeUndefined();
    });

    it('rejects saving an institute locked by another user', async () => {
        repository.findOne.mockResolvedValueOnce({ id: 10, locked_at: null } as Institute);
        repository.update!.mockResolvedValue({ affected: 1 } as any);
        repository.find.mockResolvedValue([{ id: 10, locked_at: new Date() } as Institute]);
        configService.get.mockResolvedValue(5);

        await service.one(10, true, 'alice');

        try {
            await service.save([{ id: 10, label: 'Blocked' } as Institute], 'mallory');
            fail('service.save should reject institute updates while locked by another user');
        } catch (error) {
            expect(error).toBeInstanceOf(HttpException);
            expect((error as HttpException).getResponse()).toMatchObject({
                statusCode: 409,
                code: ApiErrorCode.ENTITY_LOCKED,
            });
        }
        expect(repository.save).not.toHaveBeenCalled();
    });

    it('rejects saving an institute with id 0 when that record is locked by another user', async () => {
        EditLockOwnerStore.setOwner('institute', 0, 'alice');
        repository.find.mockResolvedValue([{ id: 0, locked_at: new Date() } as Institute]);
        configService.get.mockResolvedValue(5);

        try {
            await service.save([{ id: 0, label: 'Blocked zero' } as Institute], 'mallory');
            fail('service.save should reject institute id 0 updates while locked by another user');
        } catch (error) {
            expect(error).toBeInstanceOf(HttpException);
            expect((error as HttpException).getResponse()).toMatchObject({
                statusCode: 409,
                code: ApiErrorCode.ENTITY_LOCKED,
            });
        }
        expect(repository.save).not.toHaveBeenCalled();
    });

    it('allows the institute lock owner to release an active lock', async () => {
        repository.findOne.mockResolvedValueOnce({ id: 11, locked_at: null } as Institute);
        repository.update!.mockResolvedValue({ affected: 1 } as any);
        repository.find.mockResolvedValue([{ id: 11, locked_at: new Date() } as Institute]);
        repository.save.mockResolvedValue({ id: 11, locked_at: null } as any);
        configService.get.mockResolvedValue(5);

        await service.one(11, true, 'alice');

        await expect(service.save([{ id: 11, locked_at: null } as Institute], 'alice'))
            .resolves.toMatchObject({ id: 11, locked_at: null });
    });
});
