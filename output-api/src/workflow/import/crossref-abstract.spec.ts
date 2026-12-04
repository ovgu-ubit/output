import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import jsonata from 'jsonata';
import { CrossrefEnrichService } from './crossref-enrich.service';
import { CrossrefImportService } from './crossref-import.service';
import { JSONataImportService } from './jsonata-import';

const jatsAbstract = '<jats:title>Abstract</jats:title><jats:p>First paragraph.</jats:p><jats:p>Second paragraph.</jats:p>';
const abstractCases: [string | null | undefined, string | null | undefined][] = [
    [jatsAbstract, 'Abstract First paragraph. Second paragraph.'],
    [
        '<jats:abstract><jats:p specific-use="x > y">H<jats:sub>2</jats:sub>O &amp; salt.</jats:p></jats:abstract>',
        'H2O & salt.',
    ],
    ['<jats:p>Clarity & precision.</jats:p><jats:p>Next paragraph.</jats:p>', 'Clarity & precision. Next paragraph.'],
    ['<p><![CDATA[A < B &amp;]]></p><!-- comment --><p>C &lt; D</p>', 'A < B &amp; C < D'],
    ['Plain text with p < 0.05.', 'Plain text with p < 0.05.'],
    ['  A &amp; B  ', '  A &amp; B  '],
    ['', ''],
    [null, null],
    [undefined, undefined],
];

describe.each([CrossrefImportService, CrossrefEnrichService])('%p abstract', (serviceType) => {
    const service = Object.create(serviceType.prototype);

    it.each(abstractCases)('extracts the abstract text from %j', (abstract, expected) => {
        expect(service.getAbstract({ abstract })).toBe(expected);
    });
});

describe.each([
    'Crossref Import_v4.json',
    'Crossref Enrich_v3.json',
])('%s abstract', (file) => {
    const { mapping } = JSON.parse(readFileSync(resolve(__dirname, '../../../templates/import', file), 'utf8'));
    const expression = jsonata(mapping);

    it.each(abstractCases)('maps abstract %j using JSONata', async (abstract, expected) => {
        const result = await expression.evaluate({ abstract });
        expect(result.abstract).toBe(expected);
    });
});

it('preserves the mapped abstract when the workflow has no cleanup rule', async () => {
    const service = Object.create(JSONataImportService.prototype);
    service.importDefinition = { strategy: { get_items: '$.items' } };
    service.importConfig = '{"abstract": abstract}';

    const [result] = await service.getData({
        config: { url: 'https://api.crossref.org/works' },
        data: { items: [{ abstract: jatsAbstract }] },
    });

    expect(result.abstract).toBe(jatsAbstract);
});
