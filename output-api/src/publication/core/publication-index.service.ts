import { publicationGrossAmountSql } from '../../invoice/invoice-costs';
import { Injectable, Optional } from '@nestjs/common';
import { PublicationTagService } from '../tags/publication-tag.service';
import { InjectRepository } from '@nestjs/typeorm';
import {
    CompareOperation,
    getPublicationFilterValueValidationError,
    getPublicationFilterFieldDefinition,
    isPublicationFilterOperationAllowed,
    JoinOperation,
    IndexPage,
    PUBLICATION_INDEX_COLUMNS,
    PublicationFilterFieldType,
    PublicationIndex,
    PublicationIndexColumn,
    PublicationIndexPageRequest,
    SearchFilter,
    SearchFilterValue,
} from '@output/interfaces';
import {
    Between,
    Brackets,
    ILike,
    Repository,
    SelectQueryBuilder,
    WhereExpressionBuilder,
} from 'typeorm';
import { createForbiddenHttpException, createInvalidRequestHttpException } from '../../common/api-error';
import { AppConfigService } from '../../config/app-config.service';
import { InstituteService } from '../../institute/institute.service';
import { Publication } from './Publication.entity';
import { PublicationFilterService } from './publication-filter.service';
import { indexLikePattern, indexSearchColumns, validateIndexPageBounds } from '../../common/index-page';

export interface GetAllPublicationOptions {
    serializeDates?: boolean;
    /** Internal query capability; tag objects are not included in export results. */
    canReadTags?: boolean;
}

interface FilterPredicate {
    clause: string;
    parameters?: Record<string, unknown>;
}

type PublicationFilterJoin =
    | 'contract'
    | 'cost_center'
    | 'cost_type'
    | 'funder'
    | 'greater_entity'
    | 'identifier'
    | 'invoice'
    | 'language'
    | 'oa_category'
    | 'publication_type'
    | 'publisher';

interface PublicationFilterContext {
    canReadTags?: boolean;
    joinedRelations: Set<string>;
    requestedJoins: Set<PublicationFilterJoin>;
}

@Injectable()
export class PublicationIndexService {
    constructor(
        @InjectRepository(Publication) private pubRepository: Repository<Publication>,
        private configService: AppConfigService,
        private instService: InstituteService,
        private publicationFilterService: PublicationFilterService,
        @Optional() private readonly tags?: PublicationTagService,
    ) { }

    public async getAllForReportingYear(yop: number | null | undefined, reader = false) {
        const canRead = reader === true;
        let reportingYear = yop;
        if (!reportingYear) {
            reportingYear = Number(await this.configService.get('reporting_year'));
        }

        const beginDate = new Date(Date.UTC(reportingYear, 0, 1, 0, 0, 0, 0));
        const endDate = new Date(Date.UTC(reportingYear, 11, 31, 23, 59, 59, 999));

        const publications = await this.pubRepository.find({
            where: [{ pub_date: Between(beginDate, endDate) }],
            relations: {
                oa_category: true,
                invoices: canRead,
                authorPublications: {
                    author: true,
                    institute: true,
                },
                greater_entity: true,
                pub_type: true,
                publisher: true,
                contract: true,
                funders: true,
            }
        });

        if (canRead) await this.tags?.attach(publications);
        return this.filterAuthorInternalRemarks(publications, canRead);
    }

    private filterAuthorInternalRemarks(publications: Publication[], reader: boolean): Publication[] {
        if (reader) return publications;

        publications.forEach(publication => {
            publication.authorPublications?.forEach(authorPublication => {
                if (authorPublication.author) {
                    authorPublication.author.internal_remark = undefined;
                }
            });
        });

        return publications;
    }

    public async getIndexEntries(yop: number, soft?: boolean, canReadNetCosts = false): Promise<PublicationIndex[]> {
        if ((yop === null || yop === undefined) && !soft) {
            throw createInvalidRequestHttpException('reporting year or soft has to be given');
        }

        if (soft) return this.softIndex(canReadNetCosts);

        const reportingYear = Number(yop);
        if (Number.isNaN(reportingYear)) return this.index(null, canReadNetCosts);
        return this.index(reportingYear, canReadNetCosts);
    }

    public async getAll(filter?: SearchFilter, options?: GetAllPublicationOptions) {
        let query = this.pubRepository.createQueryBuilder("publication")
            .leftJoinAndSelect("publication.publisher", 'publisher')
            .leftJoinAndSelect("publication.oa_category", "oa_category")
            .leftJoinAndSelect("publication.pub_type", "publication_type")
            .leftJoinAndSelect("publication.contract", "contract")
            .leftJoinAndSelect("publication.greater_entity", "greater_entity")
            .leftJoinAndSelect("publication.funders", "funder")
            .leftJoinAndSelect("publication.authorPublications", "authorPublications")
            .leftJoinAndSelect("publication.supplements", "supplements")
            .leftJoinAndSelect("publication.identifiers", "identifier")
            .leftJoinAndSelect("authorPublications.author", "author")
            .leftJoinAndSelect("authorPublications.institute", "institute")
            .leftJoinAndSelect("authorPublications.role", "role")
            .leftJoinAndSelect("publication.invoices", "invoice")
            .leftJoinAndSelect("invoice.cost_items", "cost_item")
            .leftJoinAndSelect("invoice.cost_center", "cost_center")
            .leftJoinAndSelect("cost_item.cost_type", "cost_type");

        const filterContext = this.createFilterContext([
            'publisher',
            'oa_category',
            'publication_type',
            'contract',
            'greater_entity',
            'funder',
            'authorPublications',
            'supplements',
            'identifier',
            'author',
            'institute',
            'invoice',
            'cost_item',
            'cost_center',
            'cost_type',
        ]);

        filterContext.canReadTags = options?.canReadTags === true;
        query = await this.filter(filter, query, filterContext);

        if (filter?.expressions?.some(expression => expression.key === 'delete_date')) {
            // Change only the root publication scope, after relation joins have
            // already applied their own soft-delete restrictions.
            query.withDeleted();
        }

        const res = await query.getMany();
        if (!options?.serializeDates) return res;
        return this.serializeExportPublications(res);
    }

    public async indexQuery(
        filterContext = this.createFilterContext(),
        canReadNetCosts = false,
        includeTags?: boolean,
    ): Promise<SelectQueryBuilder<Publication>> {
        const pubIndexColumns = (await this.configService.get("pub_index_columns")) ?? {};
        filterContext.canReadTags = canReadNetCosts;
        let query = this.pubRepository.createQueryBuilder("publication")
            .leftJoin("publication.authorPublications", "authorPublications")
            .leftJoin("authorPublications.author", "author")
            .leftJoin("authorPublications.institute", "institute")
            .select("publication.id", "id")
            .addSelect("publication.locked", "locked")
            .groupBy("publication.id");

        if (canReadNetCosts && (includeTags ?? pubIndexColumns["tags"])) {
            query.addSelect(`(SELECT STRING_AGG(t.label, '; ' ORDER BY t.label) FROM publication_tag_assignment a
                JOIN publication_tag t ON t.id = a.tag_id WHERE a.publication_id = publication.id)`, 'tags');
        }
        if (pubIndexColumns["title"]) {
            query = query.addSelect("publication.title", "title").addGroupBy("publication.title");
        }
        if (pubIndexColumns["doi"]) {
            query = query.addSelect("publication.doi", "doi").addGroupBy("publication.doi");
        }
        if (pubIndexColumns["authors"]) {
            query = query.addSelect("publication.authors", "authors").addGroupBy("publication.authors");
        }
        if (pubIndexColumns["authors_inst"]) {
            query = query.addSelect("STRING_AGG(CASE WHEN (author.last_name IS NOT NULL) THEN CONCAT(author.last_name, ', ', author.first_name) ELSE NULL END, '; ')", "authors_inst")
                .addSelect("STRING_AGG(CASE WHEN \"authorPublications\".\"corresponding\" THEN CONCAT(author.last_name, ', ', author.first_name) ELSE NULL END, '; ')", "corr_author");
        }
        if (pubIndexColumns["corr_inst"]) {
            query = query.addSelect("STRING_AGG(CASE WHEN \"authorPublications\".\"corresponding\" THEN \"institute\".\"label\" ELSE NULL END, '; ')", "corr_inst");
        }
        if (pubIndexColumns["greater_entity"]) {
            filterContext.joinedRelations.add("greater_entity");
            query = query.leftJoin("publication.greater_entity", "greater_entity").addSelect("greater_entity.label", "greater_entity").addGroupBy("greater_entity.label");
        }
        if (pubIndexColumns["oa_category"]) {
            filterContext.joinedRelations.add("oa_category");
            query = query.leftJoin("publication.oa_category", "oa_category").addSelect("oa_category.label", "oa_category").addGroupBy("oa_category.label");
        }
        if (pubIndexColumns["locked_status"]) {
            query = query.addSelect("CONCAT(CAST(publication.locked_author AS INT),CAST(publication.locked_biblio AS INT),CAST(publication.locked_oa AS INT),CAST(publication.locked_finance AS INT))", "locked_status");
        }
        if (pubIndexColumns["status"]) {
            query = query.addSelect("publication.status", "status").addGroupBy("publication.status");
        }
        if (pubIndexColumns["edit_date"]) {
            query = query.addSelect("publication.edit_date", "edit_date");
        }
        if (pubIndexColumns["import_date"]) {
            query = query.addSelect("publication.import_date", "import_date");
        }
        if (pubIndexColumns["pub_type"]) {
            filterContext.joinedRelations.add("publication_type");
            query = query.leftJoin("publication.pub_type", "publication_type").addSelect("publication_type.label", "pub_type").addGroupBy("publication_type.label");
        }
        if (pubIndexColumns["contract"]) {
            filterContext.joinedRelations.add("contract");
            query = query.leftJoin("publication.contract", "contract").addSelect("contract.label", "contract").addGroupBy("contract.label");
        }
        if (pubIndexColumns["publisher"]) {
            filterContext.joinedRelations.add("publisher");
            query = query.leftJoin("publication.publisher", "publisher").addSelect("publisher.label", "publisher").addGroupBy("publisher.label");
        }
        if (pubIndexColumns["pub_date"]) {
            query = query.addSelect("publication.pub_date", "pub_date").addGroupBy("publication.pub_date");
        }
        if (pubIndexColumns["link"]) {
            query = query.addSelect("publication.link", "link");
        }
        if (pubIndexColumns["data_source"]) {
            query = query.addSelect("publication.dataSource", "data_source");
        }
        if (canReadNetCosts && pubIndexColumns["net_costs"]) {
            query = query.addSelect(
                publicationGrossAmountSql(),
                "net_costs",
            );
        }

        return query;
    }

    public async index(yop: number, canReadNetCosts = false): Promise<PublicationIndex[]> {
        const indexQuery = this.indexQuery(undefined, canReadNetCosts);
        let query;
        if (yop) {
            const beginDate = new Date(Date.UTC(yop, 0, 1, 0, 0, 0, 0));
            const endDate = new Date(Date.UTC(yop, 11, 31, 23, 59, 59, 999));

            query = (await indexQuery)
                .where('publication.pub_date >= :beginDate', { beginDate })
                .andWhere('publication.pub_date <= :endDate', { endDate })
                .orWhere(new Brackets(qb => {
                    qb.where('publication.pub_date is null')
                        .andWhere(new Brackets(qb => {
                            qb.where('publication.pub_date_print >= :beginDate and publication.pub_date_print <= :endDate', { beginDate, endDate })
                                .orWhere('publication.pub_date_accepted >= :beginDate and publication.pub_date_accepted <= :endDate', { beginDate, endDate })
                                .orWhere('publication.pub_date_submitted >= :beginDate and publication.pub_date_submitted <= :endDate', { beginDate, endDate });
                        }));
                }));
        } else {
            query = (await indexQuery)
                .where('publication.pub_date IS NULL')
                .andWhere('publication.pub_date_print IS NULL')
                .andWhere('publication.pub_date_accepted IS NULL')
                .andWhere('publication.pub_date_submitted IS NULL');
        }
        return this.hydrateTags(await query.getRawMany(), canReadNetCosts);
    }

    public async softIndex(canReadNetCosts = false): Promise<PublicationIndex[]> {
        const query = (await this.indexQuery(undefined, canReadNetCosts))
            .withDeleted()
            .where("publication.delete_date is not null");

        return this.hydrateTags(await query.getRawMany(), canReadNetCosts);
    }

    public async getIndexPage(
        request: PublicationIndexPageRequest,
        canReadNetCosts = false,
    ): Promise<IndexPage<PublicationIndex>> {
        if (!canReadNetCosts && (request.include_tags || request.search_columns?.includes('tags') || request.sort?.some(sort => sort.key === 'tags')
            || Object.prototype.hasOwnProperty.call(request.column_filters ?? {}, 'tags'))) {
            throw createForbiddenHttpException('Tags are internal.');
        }
        const page = request.page ?? 0;
        const pageSize = request.page_size ?? 10;
        validateIndexPageBounds(page, pageSize);

        const filterContext = this.createFilterContext();
        let indexQuery = await this.indexQuery(filterContext, canReadNetCosts, request.include_tags);
        if (request.filter) indexQuery = await this.filter(request.filter, indexQuery, filterContext, true);
        const hasExtendedFilters = !!request.filter?.expressions?.length || !!request.paths?.length;

        if (request.soft) {
            indexQuery = indexQuery.withDeleted().andWhere('publication.delete_date IS NOT NULL');
        } else if (!request.all_reporting_years && !hasExtendedFilters) {
            const configuredYear = request.reporting_year === undefined
                ? Number(await this.configService.get('reporting_year'))
                : request.reporting_year;
            indexQuery = this.applyReportingYearScope(
                indexQuery,
                configuredYear !== null && Number.isFinite(Number(configuredYear)) ? Number(configuredYear) : null,
            );
        }
        indexQuery = this.publicationFilterService.applyPathsToQuery(indexQuery, request.paths);

        const selectedColumns = this.getSelectedIndexColumns(indexQuery);
        const searchColumns = indexSearchColumns(request, selectedColumns);
        const pageQuery = this.pubRepository.manager.createQueryBuilder()
            .select('publication_index.*')
            .from(`(${indexQuery.getQuery()})`, 'publication_index')
            .setParameters(indexQuery.getParameters());

        if (request.q?.trim()) {
            const pattern = indexLikePattern(request.q);
            if (!searchColumns.length) pageQuery.andWhere('FALSE');
            else {
                pageQuery.andWhere(new Brackets(where => {
                    searchColumns.forEach((column, index) => {
                        const clause = `${this.indexColumnExpression(column)} ILIKE :index_search ESCAPE '\\'`;
                        if (index === 0) where.where(clause);
                        else where.orWhere(clause);
                    });
                }), { index_search: pattern });
            }
        }

        for (const [index, [column, value]] of Object.entries(request.column_filters ?? {}).entries()) {
            if (typeof value !== 'string') throw createInvalidRequestHttpException(`Invalid filter value for index column: ${column}`);
            if (!value.trim()) continue;
            this.assertSelectedIndexColumn(column, selectedColumns);
            pageQuery.andWhere(
                `${this.indexColumnExpression(column)} ILIKE :index_column_filter_${index} ESCAPE '\\'`,
                { [`index_column_filter_${index}`]: indexLikePattern(value) },
            );
        }

        const countQuery = pageQuery.clone().select('COUNT(*)', 'total');
        const sort = request.sort ?? [];
        const sortedColumns = new Set<string>();
        for (const criterion of sort) {
            this.assertSelectedIndexColumn(criterion.key, selectedColumns);
            if (!['asc', 'desc'].includes(criterion.direction)) {
                throw createInvalidRequestHttpException(`Invalid sort direction for index column: ${criterion.key}`);
            }
            if (sortedColumns.has(criterion.key)) continue;
            pageQuery.addOrderBy(
                `publication_index."${criterion.key}"`,
                criterion.direction === 'asc' ? 'ASC' : 'DESC',
                criterion.direction === 'asc' ? 'NULLS FIRST' : 'NULLS LAST',
            );
            sortedColumns.add(criterion.key);
        }
        if (!sortedColumns.has('id')) pageQuery.addOrderBy('publication_index."id"', 'ASC');
        pageQuery.offset(page * pageSize).limit(pageSize);

        const [items, count] = await Promise.all([
            pageQuery.getRawMany<PublicationIndex>(),
            countQuery.getRawOne<{ total: string }>(),
        ]);
        return {
            items: await this.hydrateTags(items, canReadNetCosts),
            total: Number(count?.total ?? 0),
            page,
            page_size: pageSize,
        };
    }

    public async filterIndex(filter: SearchFilter, canReadNetCosts = false) {
        const filterContext = this.createFilterContext();
        return this.hydrateTags(await (await this.filter(filter, await this.indexQuery(filterContext, canReadNetCosts), filterContext)).getRawMany(), canReadNetCosts);
    }

    private async hydrateTags(rows: PublicationIndex[], internal: boolean): Promise<PublicationIndex[]> {
        if (internal && rows.some(row => Object.prototype.hasOwnProperty.call(row, 'tags'))) await this.tags?.attach(rows);
        return rows;
    }

    private applyReportingYearScope(
        query: SelectQueryBuilder<Publication>,
        reportingYear: number | null,
    ): SelectQueryBuilder<Publication> {
        if (reportingYear) {
            const beginDate = new Date(Date.UTC(reportingYear, 0, 1, 0, 0, 0, 0));
            const endDate = new Date(Date.UTC(reportingYear, 11, 31, 23, 59, 59, 999));
            return query.andWhere(new Brackets(year => year
                .where('publication.pub_date >= :pageBeginDate AND publication.pub_date <= :pageEndDate')
                .orWhere(new Brackets(fallback => fallback
                    .where('publication.pub_date IS NULL')
                    .andWhere(new Brackets(date => date
                        .where('publication.pub_date_print >= :pageBeginDate AND publication.pub_date_print <= :pageEndDate')
                        .orWhere('publication.pub_date_accepted >= :pageBeginDate AND publication.pub_date_accepted <= :pageEndDate')
                        .orWhere('publication.pub_date_submitted >= :pageBeginDate AND publication.pub_date_submitted <= :pageEndDate'))))),
            ), { pageBeginDate: beginDate, pageEndDate: endDate });
        }
        return query
            .andWhere('publication.pub_date IS NULL')
            .andWhere('publication.pub_date_print IS NULL')
            .andWhere('publication.pub_date_accepted IS NULL')
            .andWhere('publication.pub_date_submitted IS NULL');
    }

    private getSelectedIndexColumns(query: SelectQueryBuilder<Publication>): PublicationIndexColumn[] {
        const allowed = new Set<string>(PUBLICATION_INDEX_COLUMNS);
        return query.expressionMap.selects
            .map(select => select.aliasName)
            .filter((column): column is PublicationIndexColumn => !!column && allowed.has(column));
    }

    private assertSelectedIndexColumn(column: string, selectedColumns: PublicationIndexColumn[]): asserts column is PublicationIndexColumn {
        if (!PUBLICATION_INDEX_COLUMNS.includes(column as PublicationIndexColumn)) {
            throw createInvalidRequestHttpException(`Unsupported index column: ${column}`);
        }
        if (!selectedColumns.includes(column as PublicationIndexColumn)) {
            throw createInvalidRequestHttpException(`Index column is not available in the current projection: ${column}`);
        }
    }

    private indexColumnExpression(column: string): string {
        return `COALESCE(CAST(publication_index."${column}" AS text), '')`;
    }

    public async filter(
        filter: SearchFilter,
        indexQuery: SelectQueryBuilder<Publication>,
        filterContext = this.createFilterContext(),
        groupExpressions = false,
    ): Promise<SelectQueryBuilder<Publication>> {
        const predicates: { clause: string; parameters?: Record<string, unknown>; operation: JoinOperation }[] = [];
        let filterIndex = 0;
        if (filter) for (const expr of filter.expressions) {
            let compareOperation = expr.comp;
            let filterValue: SearchFilterValue = expr.value;
            if (expr.key === 'tag_id' && !filterContext.canReadTags) throw createForbiddenHttpException('Tag filters are internal.');
            this.validateFilterExpression(expr.key, compareOperation);
            this.validateFilterValue(expr.key, expr.value);

            if (expr.key === 'institute_id' || expr.key === 'institute_id_corr') {
                const instituteIds = this.normalizeIntegerValues(expr.value, expr.key);
                compareOperation = CompareOperation.IN;
                filterValue = instituteIds.length > 0 && expr.include_sub_institutes !== false
                    ? await this.instService.findInstituteIdsIncludingSubInstitutes(instituteIds)
                    : instituteIds;
            }

            const predicate = this.buildFilterPredicate(expr.key, compareOperation, filterValue, `filter_${filterIndex}`, filterContext);
            filterIndex++;
            const clause = expr.op === JoinOperation.AND_NOT ? `NOT (${predicate.clause})` : predicate.clause;
            predicates.push({ clause, parameters: predicate.parameters, operation: expr.op });
        }
        const applyExpressions = (where: WhereExpressionBuilder): void => {
            predicates.forEach((predicate, index) => {
                if (index === 0) where.where(predicate.clause, predicate.parameters);
                else if (predicate.operation === JoinOperation.OR) where.orWhere(predicate.clause, predicate.parameters);
                else if (predicate.operation === JoinOperation.AND || predicate.operation === JoinOperation.AND_NOT) {
                    where.andWhere(predicate.clause, predicate.parameters);
                }
            });
        };
        if (predicates.length) {
            if (groupExpressions) {
                // Scope restrictions must apply to the entire extended filter, including OR branches.
                indexQuery.where(new Brackets(applyExpressions));
            } else {
                applyExpressions(indexQuery);
            }
        }
        return this.applyRequestedJoins(indexQuery, filterContext);
    }

    public getReportingYears() {
        const query = this.pubRepository.createQueryBuilder("publication")
            .select("CASE WHEN publication.pub_date IS NOT NULL THEN extract('Year' from publication.pub_date at time zone 'UTC') " +
                "WHEN publication.pub_date_print IS NOT NULL THEN extract('Year' from publication.pub_date_print at time zone 'UTC') " +
                "WHEN publication.pub_date_accepted IS NOT NULL THEN extract('Year' from publication.pub_date_accepted at time zone 'UTC') " +
                "WHEN publication.pub_date_submitted IS NOT NULL THEN extract('Year' from publication.pub_date_submitted at time zone 'UTC') " +
                "ELSE NULL END"
                , 'year')
            .distinct(true)
            .orderBy('year', 'DESC');
        return query.getRawMany() as Promise<{ year: string }[]>;
    }

    public isDOIvalid(pub: Publication): boolean {
        return !!(pub.doi && /10\.[0-9]{4,9}\/[-._;()/:A-Z0-9]+/i.test(pub.doi));
    }

    public async checkDOIorTitleAlreadyExists(doi: string, title: string) {
        if (!doi) doi = 'empty';
        if (!title) title = 'empty';
        return (await this.pubRepository.findOne({
            where: [
                { doi: ILike(doi.trim() + '%') },
                { title: ILike(title.trim() + '%') }],
            withDeleted: true
        })) !== null;
    }

    public async getPubwithDOIorTitle(doi: string, title: string): Promise<Publication> {
        if (!doi) doi = 'empty';
        if (!title) title = 'empty';
        return this.pubRepository.findOne({
            where: [
                { doi: ILike(doi.trim() + '%') },
                { title: ILike(title.trim() + '%') }],
            relations: {
                pub_type: true,
                greater_entity: true,
                publisher: true,
                oa_category: true,
                contract: true,
                funders: true,
                language: true,
                identifiers: true,
                supplements: true,
                invoices: {
                    cost_items: {
                        cost_type: true
                    }
                },
                authorPublications: {
                    author: {
                        institutes: true
                    },
                    institute: true,
                    role: true
                }
            },
            withDeleted: true
        });
    }

    private validateFilterExpression(key: string, compareOperation: CompareOperation): void {
        if (!getPublicationFilterFieldDefinition(key)) {
            throw createInvalidRequestHttpException(`Unsupported filter key: ${key}`);
        }
        if (!isPublicationFilterOperationAllowed(key, compareOperation)) {
            throw createInvalidRequestHttpException(`Unsupported compare operation for ${key}`);
        }
    }

    private validateFilterValue(key: string, value: SearchFilterValue): void {
        const validationError = getPublicationFilterValueValidationError(key, value);
        if (validationError === 'number') throw createInvalidRequestHttpException(`${key} must be a number`);
        if (validationError === 'integer') throw createInvalidRequestHttpException(`${key} must be an integer`);
        if (validationError === 'boolean') throw createInvalidRequestHttpException(`${key} must be a boolean`);
    }

    private getFilterFieldType(key: string): PublicationFilterFieldType {
        return getPublicationFilterFieldDefinition(key)?.type ?? 'string';
    }

    private normalizeComparableValue(key: string, value: SearchFilterValue): string | number | boolean | null {
        const fieldType = this.getFilterFieldType(key);
        if (fieldType === 'number') return this.normalizeNumberValue(value, key);
        if (fieldType === 'id' || fieldType === 'year') return this.normalizeIntegerValue(value, key);
        if (fieldType === 'boolean') return this.normalizeBooleanValue(value, key);
        return this.getSingleFilterValue(value);
    }

    private normalizeComparableValues(key: string, value: SearchFilterValue): Array<string | number | boolean> {
        const fieldType = this.getFilterFieldType(key);
        const values = this.normalizeInValues(value);
        if (fieldType === 'number') return values.map((entry) => this.normalizeNumberValue(entry, key));
        if (fieldType === 'id' || fieldType === 'year') return values.map((entry) => this.normalizeIntegerValue(entry, key));
        if (fieldType === 'boolean') return values.map((entry) => this.normalizeBooleanValue(entry, key));
        return values;
    }

    private normalizeNumberValue(value: SearchFilterValue, key: string): number {
        const rawValue = this.getSingleFilterValue(value);
        if (rawValue === null || rawValue === undefined || (typeof rawValue === 'string' && rawValue.trim() === '')) {
            throw createInvalidRequestHttpException(`${key} must be a number`);
        }
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw createInvalidRequestHttpException(`${key} must be a number`);
        }
        return numberValue;
    }

    private normalizeIntegerValue(value: SearchFilterValue, key: string): number {
        const numberValue = this.normalizeNumberValue(value, key);
        if (!Number.isInteger(numberValue)) {
            throw createInvalidRequestHttpException(`${key} must be an integer`);
        }
        return numberValue;
    }

    private normalizeIntegerValues(value: SearchFilterValue, key: string): number[] {
        return this.normalizeInValues(value).map((entry) => this.normalizeIntegerValue(entry, key));
    }

    private normalizeBooleanValue(value: SearchFilterValue, key: string): boolean {
        const rawValue = this.getSingleFilterValue(value);
        if (typeof rawValue === 'boolean') return rawValue;
        const normalized = String(rawValue).toLowerCase();
        if (normalized === 'true' || normalized === 'wahr' || normalized === '1' || normalized === 'ja') return true;
        if (normalized === 'false' || normalized === 'falsch' || normalized === '0' || normalized === 'nein') return false;
        throw createInvalidRequestHttpException(`${key} must be a boolean`);
    }

    private getSingleFilterValue(value: SearchFilterValue): string | number | boolean | null {
        return Array.isArray(value) ? value[0] ?? null : value;
    }

    private getYearDateRange(year: number) {
        return {
            beginDate: new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0)),
            endDate: new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999)),
        };
    }

    private buildFilterPredicate(
        key: string,
        compareOperation: CompareOperation,
        value: SearchFilterValue,
        parameterPrefix: string,
        filterContext: PublicationFilterContext,
    ): FilterPredicate {
        switch (compareOperation) {
            case CompareOperation.EQUALS:
                return this.buildEqualsPredicate(key, value, parameterPrefix, filterContext);
            case CompareOperation.INCLUDES:
                return this.buildLikePredicate(key, value, parameterPrefix, 'contains', filterContext);
            case CompareOperation.STARTS_WITH:
                return this.buildLikePredicate(key, value, parameterPrefix, 'startsWith', filterContext);
            case CompareOperation.GREATER_THAN:
                return this.buildComparablePredicate(key, value, parameterPrefix, '>', filterContext);
            case CompareOperation.SMALLER_THAN:
                return this.buildComparablePredicate(key, value, parameterPrefix, '<', filterContext);
            case CompareOperation.IN:
                return this.buildInPredicate(key, value, parameterPrefix, filterContext);
            default:
                throw createInvalidRequestHttpException(`Unsupported compare operation for ${key}`);
        }
    }

    private buildEqualsPredicate(
        key: string,
        value: SearchFilterValue,
        parameterPrefix: string,
        filterContext: PublicationFilterContext,
    ): FilterPredicate {
        if (key === 'tag_id') {
            return this.tagPredicate([this.normalizeIntegerValue(value, key)], parameterPrefix);
        }
        if (key === 'invoice_year') {
            const { beginDate, endDate } = this.getYearDateRange(this.normalizeIntegerValue(value, 'invoice_year'));
            this.requestJoin(filterContext, 'invoice');
            return {
                clause: `invoice.date > :${parameterPrefix}_beginDate AND invoice.date < :${parameterPrefix}_endDate`,
                parameters: {
                    [`${parameterPrefix}_beginDate`]: beginDate,
                    [`${parameterPrefix}_endDate`]: endDate,
                }
            };
        }

        if (key === 'delete_date' && value === null) {
            return { clause: 'publication.delete_date IS NULL' };
        }

        if (key === 'pub_date' && !value) {
            return {
                clause: 'publication.pub_date IS NULL AND publication.pub_date_print IS NULL AND publication.pub_date_accepted IS NULL AND publication.pub_date_submitted IS NULL'
            };
        }

        if (key === 'inst_authors') {
            return this.buildAuthorNameExistsPredicate(
                `concat(author_filter.last_name, ', ' ,author_filter.first_name) = :${parameterPrefix}`,
                { [parameterPrefix]: String(Array.isArray(value) ? value[0] ?? '' : value ?? '') }
            );
        }

        if (key === 'institute') {
            return this.buildInstituteExistsPredicate(
                `institute_filter.label = :${parameterPrefix}`,
                { [parameterPrefix]: String(Array.isArray(value) ? value[0] ?? '' : value ?? '') }
            );
        }

        if (key === 'author_id') {
            return this.buildAuthorPublicationExistsPredicate(
                [`ap."authorId" = :${parameterPrefix}`],
                { [parameterPrefix]: this.normalizeIntegerValue(value, key) }
            );
        }

        if (key === 'author_id_corr') {
            return this.buildAuthorPublicationExistsPredicate(
                [`ap."authorId" = :${parameterPrefix}`, 'ap."corresponding" = true'],
                { [parameterPrefix]: this.normalizeIntegerValue(value, key) }
            );
        }

        if (key === 'institute_id') {
            return this.buildAuthorPublicationExistsInPredicate('ap."instituteId"', value, parameterPrefix);
        }

        if (key === 'institute_id_corr') {
            return this.buildAuthorPublicationExistsInPredicate(
                'ap."instituteId"',
                value,
                parameterPrefix,
                ['ap."corresponding" = true']
            );
        }

        const expression = this.resolveFilterExpression(key, filterContext);
        return {
            clause: `${expression} = :${parameterPrefix}`,
            parameters: { [parameterPrefix]: this.normalizeComparableValue(key, value) }
        };
    }

    private buildLikePredicate(
        key: string,
        value: SearchFilterValue,
        parameterPrefix: string,
        mode: 'contains' | 'startsWith',
        filterContext: PublicationFilterContext,
    ): FilterPredicate {
        const rawValue = String(Array.isArray(value) ? value[0] ?? '' : value ?? '');
        const parameterValue = mode === 'contains' ? `%${rawValue}%` : `${rawValue}%`;

        if (key === 'inst_authors') {
            return this.buildAuthorNameExistsPredicate(
                `concat(author_filter.last_name, ', ' ,author_filter.first_name) ILIKE :${parameterPrefix}`,
                { [parameterPrefix]: parameterValue }
            );
        }

        if (key === 'institute') {
            return this.buildInstituteExistsPredicate(
                `institute_filter.label ILIKE :${parameterPrefix}`,
                { [parameterPrefix]: parameterValue }
            );
        }

        const expression = this.resolveFilterExpression(key, filterContext);
        return {
            clause: `${expression} ILIKE :${parameterPrefix}`,
            parameters: { [parameterPrefix]: parameterValue }
        };
    }

    private buildComparablePredicate(
        key: string,
        value: SearchFilterValue,
        parameterPrefix: string,
        operator: '>' | '<',
        filterContext: PublicationFilterContext,
    ): FilterPredicate {
        if (key === 'invoice_year') {
            const year = this.normalizeIntegerValue(value, 'invoice_year');
            this.requestJoin(filterContext, 'invoice');
            return {
                clause: `EXTRACT(YEAR FROM invoice.date) ${operator} :${parameterPrefix}`,
                parameters: { [parameterPrefix]: year }
            };
        }

        const expression = this.resolveFilterExpression(key, filterContext);
        return {
            clause: `${expression} ${operator} :${parameterPrefix}`,
            parameters: { [parameterPrefix]: this.normalizeComparableValue(key, value) }
        };
    }

    private buildInPredicate(
        key: string,
        value: SearchFilterValue,
        parameterPrefix: string,
        filterContext: PublicationFilterContext,
    ): FilterPredicate {
        if (key === 'tag_id') return this.tagPredicate(this.normalizeIntegerValues(value, key), parameterPrefix);
        const values = this.normalizeInValues(value);
        if (values.length === 0) return { clause: '1 = 0' };

        if (key === 'invoice_year') {
            const years = this.normalizeIntegerValues(value, 'invoice_year');
            if (years.length === 0) return { clause: '1 = 0' };
            this.requestJoin(filterContext, 'invoice');
            return {
                clause: `EXTRACT(YEAR FROM invoice.date) IN (:...${parameterPrefix})`,
                parameters: { [parameterPrefix]: years }
            };
        }

        if (key === 'inst_authors') {
            return this.buildAuthorNameExistsPredicate(
                `concat(author_filter.last_name, ', ' ,author_filter.first_name) IN (:...${parameterPrefix})`,
                { [parameterPrefix]: values.map((entry) => String(entry)) }
            );
        }

        if (key === 'institute') {
            return this.buildInstituteExistsPredicate(
                `institute_filter.label IN (:...${parameterPrefix})`,
                { [parameterPrefix]: values.map((entry) => String(entry)) }
            );
        }

        if (key === 'author_id') {
            return this.buildAuthorPublicationExistsInPredicate('ap."authorId"', value, parameterPrefix);
        }

        if (key === 'author_id_corr') {
            return this.buildAuthorPublicationExistsInPredicate(
                'ap."authorId"',
                value,
                parameterPrefix,
                ['ap."corresponding" = true']
            );
        }

        if (key === 'institute_id') {
            return this.buildAuthorPublicationExistsPredicate(
                [`ap."instituteId" IN (:...${parameterPrefix})`],
                { [parameterPrefix]: values }
            );
        }

        if (key === 'institute_id_corr') {
            return this.buildAuthorPublicationExistsPredicate(
                [`ap."instituteId" IN (:...${parameterPrefix})`, 'ap."corresponding" = true'],
                { [parameterPrefix]: values }
            );
        }

        const expression = this.resolveFilterExpression(key, filterContext);
        return {
            clause: `${expression} IN (:...${parameterPrefix})`,
            parameters: { [parameterPrefix]: this.normalizeComparableValues(key, value) }
        };
    }

    private normalizeInValues(value: SearchFilterValue) {
        if (Array.isArray(value)) return value.filter((entry) => entry !== undefined && entry !== null);
        return value === undefined || value === null ? [] : [value];
    }

    private tagPredicate(ids: number[], parameter: string): FilterPredicate {
        if (!ids.length) return { clause: 'FALSE' };
        return { clause: `EXISTS (SELECT 1 FROM publication_tag_assignment tag_filter
            WHERE tag_filter.publication_id = publication.id AND tag_filter.tag_id IN (:...${parameter}))`,
            parameters: { [parameter]: ids } };
    }

    private buildAuthorPublicationExistsInPredicate(
        field: string,
        value: SearchFilterValue,
        parameterPrefix: string,
        extraConditions: string[] = [],
    ): FilterPredicate {
        const values = this.normalizeIntegerValues(value, field);
        if (values.length === 0) return { clause: '1 = 0' };

        return this.buildAuthorPublicationExistsPredicate(
            [`${field} IN (:...${parameterPrefix})`, ...extraConditions],
            { [parameterPrefix]: values }
        );
    }

    private buildAuthorPublicationExistsPredicate(
        conditions: string[],
        parameters: Record<string, unknown>,
    ): FilterPredicate {
        return {
            clause: `EXISTS (SELECT 1 FROM author_publication ap WHERE ap."publicationId" = publication.id AND ${conditions.join(' AND ')})`,
            parameters,
        };
    }

    private buildAuthorNameExistsPredicate(condition: string, parameters: Record<string, unknown>): FilterPredicate {
        return {
            clause: `EXISTS (SELECT 1 FROM author_publication ap INNER JOIN author author_filter ON author_filter.id = ap."authorId" WHERE ap."publicationId" = publication.id AND ${condition})`,
            parameters,
        };
    }

    private buildInstituteExistsPredicate(condition: string, parameters: Record<string, unknown>): FilterPredicate {
        return {
            clause: `EXISTS (SELECT 1 FROM author_publication ap INNER JOIN institute institute_filter ON institute_filter.id = ap."instituteId" WHERE ap."publicationId" = publication.id AND ${condition})`,
            parameters,
        };
    }

    private resolveFilterExpression(key: string, filterContext: PublicationFilterContext) {
        switch (key) {
            case 'greater_entity':
                this.requestJoin(filterContext, 'greater_entity');
                return 'greater_entity.label';
            case 'oa_category':
                this.requestJoin(filterContext, 'oa_category');
                return 'oa_category.label';
            case 'pub_type':
                this.requestJoin(filterContext, 'publication_type');
                return 'publication_type.label';
            case 'publisher':
                this.requestJoin(filterContext, 'publisher');
                return 'publisher.label';
            case 'contract':
                this.requestJoin(filterContext, 'contract');
                return 'contract.label';
            case 'funder':
                this.requestJoin(filterContext, 'funder');
                return 'funder.label';
            case 'institute':
                return 'institute.label';
            case 'cost_center':
                this.requestJoin(filterContext, 'cost_center');
                this.requestJoin(filterContext, 'invoice');
                return 'cost_center.label';
            case 'cost_type':
                this.requestJoin(filterContext, 'invoice');
                this.requestJoin(filterContext, 'cost_type');
                return 'cost_type.label';
            case 'language':
                this.requestJoin(filterContext, 'language');
                return 'language.label';
            case 'other_ids':
                this.requestJoin(filterContext, 'identifier');
                return 'identifier.value';
            case 'contract_id':
                this.requestJoin(filterContext, 'contract');
                return 'contract.id';
            case 'funder_id':
                this.requestJoin(filterContext, 'funder');
                return 'funder.id';
            case 'greater_entity_id':
                this.requestJoin(filterContext, 'greater_entity');
                return 'greater_entity.id';
            case 'oa_category_id':
                this.requestJoin(filterContext, 'oa_category');
                return 'oa_category.id';
            case 'pub_type_id':
                this.requestJoin(filterContext, 'publication_type');
                return 'publication_type.id';
            case 'publisher_id':
                this.requestJoin(filterContext, 'publisher');
                return 'publisher.id';
            case 'cost_center_id':
                this.requestJoin(filterContext, 'cost_center');
                this.requestJoin(filterContext, 'invoice');
                return 'cost_center.id';
            case 'cost_type_id':
                this.requestJoin(filterContext, 'invoice');
                this.requestJoin(filterContext, 'cost_type');
                return 'cost_type.id';
            case 'second_pub':
            case 'secound_pub':
                return 'publication.second_pub';
            default: {
                const fieldDefinition = getPublicationFilterFieldDefinition(key);
                if (fieldDefinition && fieldDefinition.key !== 'invoice_year') return `publication.${fieldDefinition.key}`;
                throw createInvalidRequestHttpException(`Unsupported filter key: ${key}`);
            }
        }
    }

    private createFilterContext(joinedRelations: Iterable<string> = []): PublicationFilterContext {
        return {
            joinedRelations: new Set(joinedRelations),
            requestedJoins: new Set<PublicationFilterJoin>(),
        };
    }

    private requestJoin(filterContext: PublicationFilterContext, join: PublicationFilterJoin): void {
        filterContext.requestedJoins.add(join);
    }

    private applyRequestedJoins(
        indexQuery: SelectQueryBuilder<Publication>,
        filterContext: PublicationFilterContext,
    ): SelectQueryBuilder<Publication> {
        if (filterContext.requestedJoins.has('funder') && !filterContext.joinedRelations.has('funder')) {
            indexQuery = indexQuery.leftJoin('publication.funders', 'funder');
            filterContext.joinedRelations.add('funder');
        }
        if (filterContext.requestedJoins.has('language') && !filterContext.joinedRelations.has('language')) {
            indexQuery = indexQuery.leftJoin('publication.language', 'language');
            filterContext.joinedRelations.add('language');
        }
        if (filterContext.requestedJoins.has('identifier') && !filterContext.joinedRelations.has('identifier')) {
            indexQuery = indexQuery.leftJoin('publication.identifiers', 'identifier');
            filterContext.joinedRelations.add('identifier');
        }
        if (filterContext.requestedJoins.has('publication_type') && !filterContext.joinedRelations.has('publication_type')) {
            indexQuery = indexQuery.leftJoin('publication.pub_type', 'publication_type');
            filterContext.joinedRelations.add('publication_type');
        }
        if (filterContext.requestedJoins.has('greater_entity') && !filterContext.joinedRelations.has('greater_entity')) {
            indexQuery = indexQuery.leftJoin('publication.greater_entity', 'greater_entity');
            filterContext.joinedRelations.add('greater_entity');
        }
        if (filterContext.requestedJoins.has('oa_category') && !filterContext.joinedRelations.has('oa_category')) {
            indexQuery = indexQuery.leftJoin('publication.oa_category', 'oa_category');
            filterContext.joinedRelations.add('oa_category');
        }
        if (filterContext.requestedJoins.has('contract') && !filterContext.joinedRelations.has('contract')) {
            indexQuery = indexQuery.leftJoin('publication.contract', 'contract');
            filterContext.joinedRelations.add('contract');
        }
        if (filterContext.requestedJoins.has('publisher') && !filterContext.joinedRelations.has('publisher')) {
            indexQuery = indexQuery.leftJoin('publication.publisher', 'publisher');
            filterContext.joinedRelations.add('publisher');
        }
        if (filterContext.requestedJoins.has('invoice') && !filterContext.joinedRelations.has('invoice')) {
            indexQuery = indexQuery.leftJoin('publication.invoices', 'invoice');
            filterContext.joinedRelations.add('invoice');
        }
        if (filterContext.requestedJoins.has('cost_center') && !filterContext.joinedRelations.has('cost_center')) {
            indexQuery = indexQuery.leftJoin('invoice.cost_center', 'cost_center');
            filterContext.joinedRelations.add('cost_center');
        }
        if (filterContext.requestedJoins.has('cost_type') && !filterContext.joinedRelations.has('cost_type')) {
            indexQuery = indexQuery.leftJoin('invoice.cost_items', 'cost_item');
            indexQuery = indexQuery.leftJoin('cost_item.cost_type', 'cost_type');
            filterContext.joinedRelations.add('cost_item');
            filterContext.joinedRelations.add('cost_type');
        }
        return indexQuery;
    }

    private serializeExportPublications(publications: Publication[]): Publication[] {
        return publications.map((publication) => this.serializeExportPublication(publication));
    }

    private serializeExportPublication(publication: Publication): Publication {
        return {
            ...publication,
            import_date: this.serializeDate(publication.import_date),
            edit_date: this.serializeDate(publication.edit_date),
            delete_date: this.serializeDate(publication.delete_date),
            locked_at: this.serializeDate(publication.locked_at),
            pub_date: this.serializeDate(publication.pub_date),
            pub_date_print: this.serializeDate(publication.pub_date_print),
            pub_date_accepted: this.serializeDate(publication.pub_date_accepted),
            pub_date_submitted: this.serializeDate(publication.pub_date_submitted),
            invoices: publication.invoices?.map((invoice) => ({
                ...invoice,
                date: this.serializeDate(invoice.date),
                booking_date: this.serializeDate(invoice.booking_date),
            })),
        };
    }

    private serializeDate(date?: Date) {
        return date ? new Date(date) : date;
    }
}
