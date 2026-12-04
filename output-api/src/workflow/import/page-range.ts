export function getPageCountFromRange(range: unknown): number | undefined {
    if (typeof range !== 'string') return undefined;

    const pages = range.split('-');
    if (pages.length !== 2) return undefined;

    const [firstPage, lastPage] = pages;
    if (!firstPage.trim() || !lastPage.trim()) return undefined;

    const count = Number(lastPage) - Number(firstPage) + 1;
    return Number.isNaN(count) ? undefined : count;
}
