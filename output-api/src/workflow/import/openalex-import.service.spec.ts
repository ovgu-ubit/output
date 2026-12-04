import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import jsonata from 'jsonata';
import { OpenAlexEnrichService } from './openalex-enrich.service';
import { OpenAlexImportService } from './openalex-import.service';

describe('OpenAlexImportService', () => {
    const createService = () => {
        const service = Object.create(OpenAlexImportService.prototype);
        service.id = 'I123';
        return service;
    };

    it.each([
        ['Doe, Jane', 'Jane', 'Doe'],
        ['Jane Doe', 'Jane', 'Doe'],
    ])('joins affiliations without a leading separator for %s', (displayName, firstName, lastName) => {
        const service = createService();

        const result = service.getInstAuthors({
            authorships: [{
                institutions: [{ id: 'https://openalex.org/I123' }],
                author: { display_name: displayName, orcid: null },
                raw_affiliation_strings: ['University A', 'Institute B'],
                is_corresponding: false,
            }],
        });

        expect(result).toEqual([{
            first_name: firstName,
            last_name: lastName,
            orcid: undefined,
            affiliation: 'University A; Institute B',
            corresponding: false,
        }]);
    });

    it('returns an empty affiliation for an empty affiliation list', () => {
        const service = createService();

        const [author] = service.getInstAuthors({
            authorships: [{
                institutions: [{ id: 'https://openalex.org/I123' }],
                author: { display_name: 'Jane Doe', orcid: null },
                raw_affiliation_strings: [],
                is_corresponding: false,
            }],
        });

        expect(author.affiliation).toBe('');
    });
});

const incompletePageRanges = [
    { first_page: '17', last_page: null },
    { first_page: null, last_page: '23' },
    { first_page: null, last_page: null },
    { first_page: '17' },
    { last_page: '23' },
];

describe.each([OpenAlexImportService, OpenAlexEnrichService])('%p page count', (serviceType) => {
    const service = Object.create(serviceType.prototype);

    it.each(incompletePageRanges)('returns null for incomplete pages %j', (biblio) => {
        expect(service.getPageCount({ biblio })).toBeNull();
    });

    it('returns null when the bibliographic data is missing', () => {
        expect(service.getPageCount({})).toBeNull();
    });

    it.each([
        [{ first_page: '17', last_page: '23' }, 7],
        [{ first_page: '17', last_page: '17' }, 1],
        [{ first_page: 0, last_page: 0 }, 1],
    ])('includes both endpoints for %j', (biblio, pageCount) => {
        expect(service.getPageCount({ biblio })).toBe(pageCount);
    });
});

describe.each([
    'OpenAlex Import.json',
    'OpenAlex Import_v2.json',
    'OpenAlex Import_v3.json',
    'OpenAlex Enrich.json',
    'OpenAlex Enrich_v2.json',
    'OpenAlex Enrich_v3.json',
])('%s page count', (file) => {
    const { mapping } = JSON.parse(readFileSync(resolve(__dirname, '../../../templates/import', file), 'utf8'));
    const expression = jsonata(mapping);

    it.each(incompletePageRanges)('omits page_count for incomplete pages %j', async (biblio) => {
        const result = await expression.evaluate({ biblio, publication_year: 2024 });

        expect(result).not.toHaveProperty('page_count');
    });

    it('includes both endpoints when both pages are present', async () => {
        const result = await expression.evaluate({
            biblio: { first_page: '17', last_page: '23' },
            publication_year: 2024,
        });

        expect(result.page_count).toBe(7);
    });
});
