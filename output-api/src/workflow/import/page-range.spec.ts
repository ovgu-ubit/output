import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import jsonata from 'jsonata';
import { CrossrefEnrichService } from './crossref-enrich.service';
import { CrossrefImportService } from './crossref-import.service';
import { ScopusEnrichService } from './scopus-enrich.service';
import { ScopusImportService } from './scopus-import.service';

const incompleteRanges = ['17-', '-23', '-', '17-   ', '   -23'];

function loadMapping(file: string) {
    const { mapping } = JSON.parse(readFileSync(resolve(__dirname, '../../../templates/import', file), 'utf8'));
    return jsonata(mapping);
}

describe.each([
    { service: CrossrefImportService, field: 'page', emptyCount: undefined },
    { service: CrossrefEnrichService, field: 'page', emptyCount: undefined },
    { service: ScopusImportService, field: 'prism:pageRange', emptyCount: null },
    { service: ScopusEnrichService, field: 'prism:pageRange', emptyCount: null },
])('$service.name legacy page count', ({ service, field, emptyCount }) => {
    const importer = Object.create(service.prototype);

    it.each(incompleteRanges)('skips the incomplete range %j', (range) => {
        expect(importer.getPageCount({ [field]: range })).toBe(emptyCount);
    });

    it.each(['17-23', '17 - 23'])('counts both endpoints of %j', (range) => {
        expect(importer.getPageCount({ [field]: range })).toBe(7);
    });
});

describe.each([
    { file: 'Crossref Import.json', field: 'page', emptyCount: null },
    { file: 'Crossref Import_v2.json', field: 'page', emptyCount: null },
    { file: 'Crossref Import_v3.json', field: 'page', emptyCount: null },
    { file: 'Crossref Import_v4.json', field: 'page', emptyCount: null },
    { file: 'Crossref Enrich.json', field: 'page', emptyCount: null },
    { file: 'Crossref Enrich_v2.json', field: 'page', emptyCount: null },
    { file: 'Crossref Enrich_v3.json', field: 'page', emptyCount: null },
    { file: 'Scopus Import.json', field: 'prism:pageRange', emptyCount: undefined },
    { file: 'Scopus Import_v2.json', field: 'prism:pageRange', emptyCount: undefined },
    { file: 'Scopus Import_v3.json', field: 'prism:pageRange', emptyCount: undefined },
    { file: 'Scopus Enrich.json', field: 'prism:pageRange', emptyCount: undefined },
    { file: 'Scopus Enrich_v2.json', field: 'prism:pageRange', emptyCount: undefined },
])('$file JSONata page count', ({ file, field, emptyCount }) => {
    const expression = loadMapping(file);

    it.each(incompleteRanges)('skips the incomplete range %j', async (range) => {
        const result = await expression.evaluate({ [field]: range });

        expect(result.page_count).toBe(emptyCount);
    });

    it('counts both endpoints of a complete range', async () => {
        const result = await expression.evaluate({ [field]: '17-23' });

        expect(result.page_count).toBe(7);
    });
});

describe.each(['Scopus Import_v3.json', 'Scopus Enrich_v2.json'])('%s spaced page ranges', (file) => {
    it('counts both endpoints without passing spaces to the number conversion', async () => {
        const result = await loadMapping(file).evaluate({ 'prism:pageRange': '17 - 23' });

        expect(result.page_count).toBe(7);
    });
});

describe.each(['Crossref Import_v4.json', 'Crossref Enrich_v3.json'])('%s citation pages', (file) => {
    const expression = loadMapping(file);

    it.each([
        ['17-23', '17', '23', 7],
        ['17 - 23', '17', '23', 7],
        ['003', '003', '003', 1],
    ])('maps citation pages and count from %j', async (page, firstPage, lastPage, count) => {
        const result = await expression.evaluate({ page });

        expect(result).toMatchObject({ first_page: firstPage, last_page: lastPage, page_count: count });
    });

    it.each([...incompleteRanges, null, undefined])('omits citation pages for %j', async (page) => {
        const result = await expression.evaluate({ page });

        expect(result).not.toHaveProperty('first_page');
        expect(result).not.toHaveProperty('last_page');
        expect(result.page_count).toBeNull();
    });
});
