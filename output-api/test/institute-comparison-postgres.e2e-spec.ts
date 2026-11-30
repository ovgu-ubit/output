import { join } from 'node:path';
import { CompareOperation, GROUP, JoinOperation, STATISTIC, TIMEFRAME } from '@output/interfaces';
import { DataSource } from 'typeorm';
import { Author } from '../src/author/Author.entity';
import { Institute } from '../src/institute/Institute.entity';
import { InstituteService } from '../src/institute/institute.service';
import { Invoice } from '../src/invoice/Invoice.entity';
import { Publication } from '../src/publication/core/Publication.entity';
import { PublicationIndexService } from '../src/publication/core/publication-index.service';
import { AuthorPublication } from '../src/publication/relations/AuthorPublication.entity';
import { StatisticsService } from '../src/statistics/statistics.service';

const url = process.env.INSTITUTE_COMPARISON_TEST_URL;
const integration = url ? describe : describe.skip;

integration('Institute comparison on isolated PostgreSQL', () => {
    let source: DataSource;
    let service: InstituteService;
    let statistics: StatisticsService;
    let publicationIndex: PublicationIndexService;
    let root: Institute;
    let nonMedical: Institute;
    let medicine: Institute;
    let mathematics: Institute;
    let informatics: Institute;
    let analysis: Institute;
    let rootPublication: Publication;

    beforeAll(async () => {
        const address = new URL(url!);
        if (!['127.0.0.1', 'localhost'].includes(address.hostname)
            || !address.pathname.startsWith('/output_institute_comparison_test')) {
            throw new Error('INSTITUTE_COMPARISON_TEST_URL must identify a disposable local output_institute_comparison_test database.');
        }
        source = new DataSource({
            type: 'postgres',
            url,
            entities: [join(__dirname, '../src/**/*.entity.ts')],
            dropSchema: true,
            synchronize: true,
        });
        await source.initialize();
        const institutes = source.getTreeRepository(Institute);
        const publications = source.getRepository(Publication);
        const authors = source.getRepository(Author);
        const authorships = source.getRepository(AuthorPublication);
        const invoices = source.getRepository(Invoice);
        service = new InstituteService(source.manager, undefined, authorships, authors, source);
        statistics = new StatisticsService(publications, service);
        publicationIndex = new PublicationIndexService(publications, undefined, service, undefined);

        root = await institutes.save({ label: 'OVGU' });
        nonMedical = await institutes.save({ label: 'OVGU ohne FME', super_institute: root });
        medicine = await institutes.save({ label: 'FME', super_institute: root });
        mathematics = await institutes.save({ label: 'FMA', super_institute: nonMedical });
        informatics = await institutes.save({ label: 'FIN', super_institute: nonMedical });
        analysis = await institutes.save({ label: 'Analysis', super_institute: mathematics });
        const algebra = await institutes.save({ label: 'Algebra', super_institute: mathematics });
        const graphics = await institutes.save({ label: 'Graphik', super_institute: informatics });
        const author = await authors.save({ first_name: 'Ada', last_name: 'Lovelace', institutes: [analysis, algebra] });

        async function publish(title: string, units: (Institute | null)[], amounts: number[], corresponding = true) {
            const publication = await publications.save({ title, dataSource: 'test', pub_date: new Date('2026-01-01T00:00:00Z') });
            for (const institute of units) {
                await authorships.save({ authorId: author.id, publicationId: publication.id, institute, corresponding });
            }
            await invoices.save(amounts.map(booking_amount => ({ publication, booking_amount })));
            return publication;
        }

        await publish('Joint work', [analysis, algebra, graphics], [60, 40]);
        rootPublication = await publish('Directly assigned to OVGU', [root], [20]);
        await publish('Directly assigned to OVGU ohne FME', [nonMedical], [30]);
        await publish('Medicine', [medicine], [40]);
        await publish('Directly assigned to FMA', [mathematics], [10]);
        await publish('Missing institute', [null], [35]);
        await publish('No corresponding author', [graphics], [5], false);
        const beforeYear = await publish('Before reporting year', [root], [20]);
        await publications.update(beforeYear.id, { pub_date: () => "'2025-12-31 23:59:59.999999+00'" });
        const deleted = await publish('Deleted publication', [root], [20]);
        await publications.softDelete(deleted.id);
    }, 30000);

    afterAll(async () => {
        if (source?.isInitialized) await source.destroy();
    });

    it('compares all levels, retaining leaves and direct assignments and deduplicating within each group', async () => {
        expect(await service.comparisonLevels()).toEqual([0, 1, 2, 3]);
        const level = async (institute_level: number) => (await service.indexPage({ reporting_year: 2026, institute_level })).items;

        expect(await level(0)).toEqual([expect.objectContaining({ label: 'OVGU', pub_count: 6 })]);
        expect((await level(1)).map(row => [row.label, row.pub_count])).toEqual([
            ['OVGU (direkt)', 1], ['OVGU ohne FME', 4], ['FME', 1],
        ]);
        expect(await level(2)).toEqual(expect.arrayContaining([
            expect.objectContaining({ label: 'OVGU ohne FME (direkt)', pub_count: 1, comparison_scope: 'direct', sub_inst_count: 0 }),
            expect.objectContaining({ label: 'FME', pub_count: 1, comparison_scope: 'subtree' }),
            expect.objectContaining({ label: 'FMA', pub_count: 2, pub_count_corr: 2, author_count_total: 1, net_costs: null }),
            expect.objectContaining({ label: 'FIN', pub_count: 2, pub_count_corr: 1 }),
        ]));
        expect(await level(3)).toEqual(expect.arrayContaining([
            expect.objectContaining({ label: 'FMA (direkt)', pub_count: 1 }),
            expect.objectContaining({ label: 'Analysis', pub_count: 1 }),
            expect.objectContaining({ label: 'FME', pub_count: 1 }),
        ]));
        const readerPage = await service.indexPage({ reporting_year: 2026, institute_level: 2, q: 'FMA' }, true);
        expect(Number(readerPage.items[0].net_costs)).toBeCloseTo(10 + 2 * 100 / 3);

        const page = await service.indexPage({ reporting_year: 2026, institute_level: 2, page: 1, page_size: 1, q: 'OVGU' });
        expect(page).toMatchObject({ total: 2, items: [{ id: nonMedical.id, label: 'OVGU ohne FME (direkt)' }] });
        const legacy = await service.indexPage({ reporting_year: 2026 });
        expect(legacy.items[0]).toMatchObject({ label: 'OVGU', pub_count: 7 });
        expect(legacy.items[0].comparison_scope).toBeUndefined();
        await expect(service.indexPage({ institute_level: 4 })).rejects.toMatchObject({ status: 400 });
    });

    it('opens only direct corresponding publications for a direct group', async () => {
        const expressions = [
            { key: 'institute_id_corr', comp: CompareOperation.EQUALS, value: root.id, op: JoinOperation.AND, include_sub_institutes: false },
            { key: 'pub_date', comp: CompareOperation.GREATER_THAN, value: '2025-12-31T23:59:59.999999Z', op: JoinOperation.AND },
            { key: 'pub_date', comp: CompareOperation.SMALLER_THAN, value: '2027-01-01T00:00:00Z', op: JoinOperation.AND },
        ];
        const qb = source.getRepository(Publication).createQueryBuilder('publication').select('publication.id', 'id');
        await publicationIndex.filter({ expressions }, qb);
        expect(await qb.getRawMany()).toEqual([{ id: rootPublication.id }]);
    });

    it('keeps count and invoice totals across levels and filters by the same corresponding group', async () => {
        const group = [GROUP.INSTITUTE_CORRESPONDING];
        const time = TIMEFRAME.CURRENT_YEAR;
        for (const instituteLevel of [0, 1, 2, 3]) {
            const counts = await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time, { instituteLevel });
            const costs = await statistics.getPublicationStatistic(2026, STATISTIC.NET_COSTS, group, time,
                { instituteLevel }, undefined, { canReadNetCosts: true });
            expect(counts.reduce((sum, row) => sum + Number(row.value), 0)).toBe(7);
            expect(costs.reduce((sum, row) => sum + Number(row.value), 0)).toBe(240);
        }
        const counts = await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time, { instituteLevel: 2 });
        expect(counts).toEqual(expect.arrayContaining([
            expect.objectContaining({ institute_corr: 'OVGU (direkt)', institute_corr_id: root.id, value: 1 }),
            expect.objectContaining({ institute_corr: 'OVGU ohne FME (direkt)', institute_corr_id: nonMedical.id, value: 1 }),
            expect.objectContaining({ institute_corr: 'FMA', institute_corr_id: mathematics.id, value: 2 }),
            expect.objectContaining({ institute_corr: null, institute_corr_id: null, value: 2 }),
        ]));
        expect(counts.some(row => row.institute_corr_id === informatics.id)).toBe(false);
        const detailed = await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time, { instituteLevel: 3 });
        expect(detailed).toContainEqual(expect.objectContaining({ institute_corr_id: analysis.id, value: 1 }));
        const filtered = await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, [GROUP.LOCK], time,
            { instituteLevel: 2, instituteGroupId: [root.id, null], notInstituteGroupId: [null] });
        expect(filtered).toEqual([expect.objectContaining({ value: 1 })]);
        expect(() => statistics.getPublicationStatistic(2026, STATISTIC.NET_COSTS, group, time, { instituteLevel: 2 }))
            .toThrow();
    });

    it('keeps original institute detail in the hierarchy while filtering through a comparison group', async () => {
        const groups = [GROUP.INSTITUTE_CORRESPONDING_ORIGINAL];
        const filter = { instituteLevel: 2, instituteGroupId: [mathematics.id] };
        const rows = await statistics.getPublicationStatistic(2026, STATISTIC.NET_COSTS, groups, TIMEFRAME.CURRENT_YEAR,
            filter, undefined, { canReadNetCosts: true });

        expect(rows.map(row => [row.institute_corr_id, Number(row.value)]).sort((left, right) => left[0] - right[0]))
            .toEqual([[mathematics.id, 10], [analysis.id, 100]]);
    });

    it('filters reports by an institute branch or by its direct assignments', async () => {
        const group = [GROUP.LOCK];
        const time = TIMEFRAME.CURRENT_YEAR;
        expect(await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time,
            { instituteId: [mathematics.id] })).toEqual([expect.objectContaining({ value: 2 })]);
        expect(await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time,
            { directInstituteId: [mathematics.id] })).toEqual([expect.objectContaining({ value: 1 })]);
        expect(await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time,
            { notInstituteId: [medicine.id], notDirectInstituteId: [mathematics.id] }))
            .toEqual([expect.objectContaining({ value: 5 })]);
    });

    it('uses the original corresponding assignment for both selection and exclusion', async () => {
        const group = [GROUP.INSTITUTE_CORRESPONDING_ORIGINAL];
        const time = TIMEFRAME.CURRENT_YEAR;
        const matching = { instituteAssignment: 'corresponding' } as const;
        const involved = await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time,
            { instituteId: [informatics.id] });
        expect(involved).toContainEqual(expect.objectContaining({ institute_corr_id: analysis.id, value: 1 }));
        expect(await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time,
            { ...matching, instituteId: [informatics.id] })).toEqual([]);

        const filter = { ...matching, instituteId: [mathematics.id], notInstituteId: [informatics.id] };
        const counts = await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time, filter);
        expect(counts.map(row => [row.institute_corr_id, row.value])).toEqual([[analysis.id, 1], [mathematics.id, 1]]);
        const costs = await statistics.getPublicationStatistic(2026, STATISTIC.NET_COSTS, [GROUP.LOCK], time,
            filter, undefined, { canReadNetCosts: true });
        expect(costs.map(row => Number(row.value))).toEqual([110]);

        expect(await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time,
            { ...matching, directInstituteId: [mathematics.id] }))
            .toEqual([expect.objectContaining({ institute_corr_id: mathematics.id, value: 1 })]);
        expect(await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, group, time,
            { ...matching, instituteId: [null] }))
            .toEqual([expect.objectContaining({ institute_corr_id: null, value: 2 })]);
        const withoutUnknown = await statistics.getPublicationStatistic(2026, STATISTIC.COUNT, [GROUP.LOCK], time,
            { ...matching, notInstituteId: [null] });
        expect(withoutUnknown).toEqual([expect.objectContaining({ value: 5 })]);
    });
});
