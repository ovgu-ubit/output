import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import {  FilterOptions, GROUP, HighlightOptions, STATISTIC, TIMEFRAME  } from '@output/interfaces';
import { createForbiddenHttpException, createInvalidRequestHttpException } from '../common/api-error';
import { InstituteService } from '../institute/institute.service';
import { instituteComparisonSql } from '../institute/institute-comparison.sql';
import { Publication } from '../publication/core/Publication.entity';
import { addInvoiceAmounts } from '../invoice/invoice-costs';

const CORRESPONDING_INSTITUTE_ID = 'tmp.institute_id[array_position(tmp.corresponding, true)]';

@Injectable()
export class StatisticsService {

    autPubSubQuery = (sq: SelectQueryBuilder<any>, ordered = false): SelectQueryBuilder<any> => {
        const order = ordered ? ' ORDER BY aut_pub.id' : '';
        return sq
            .select("p.id", "p_id")
            .addSelect(`array_agg(aut_pub.corresponding${order})`, "corresponding")
            .addSelect(`array_agg(institute.label${order})`, "institute")
            .addSelect(`array_agg(institute.id${order})`, "institute_id")
            .from("publication", "p")
            .leftJoin('p.authorPublications', 'aut_pub')
            .leftJoin('aut_pub.institute', 'institute')
            .groupBy("p.id")
    }

    constructor(
        @InjectRepository(Publication) private pubRepository: Repository<Publication>,
        private instituteService: InstituteService
    ) { }

    public getPublicationStatistic(
        reportingYear: number,
        statistic: STATISTIC,
        groups: GROUP[] | undefined,
        timeframe: TIMEFRAME,
        filterOptions?: FilterOptions,
        highlightOptions?: HighlightOptions,
        options?: { canReadNetCosts?: boolean },
    ) {
        if (!reportingYear) {
            throw createInvalidRequestHttpException('year has to be given');
        }

        const normalizedGroups = !groups || (highlightOptions && Object.keys(highlightOptions).length > 0) ? [] : groups;
        if (statistic === STATISTIC.NET_COSTS && !options?.canReadNetCosts) {
            throw createForbiddenHttpException();
        }

        return this.publication_statistic(reportingYear, statistic, normalizedGroups, timeframe, filterOptions, highlightOptions);
    }

    async publication_statistic(reporting_year, statistic: STATISTIC, by_entity: GROUP[], timeframe: TIMEFRAME, filterOptions?: FilterOptions, highlightOptions?: HighlightOptions) {
        let query = this.pubRepository.createQueryBuilder('publication')
        let autPubAlready = false;
        const normalizedFilterOptions = await this.normalizeInstituteFilters(filterOptions);
        const highlightInstituteIds = await this.resolveHighlightInstituteIds(highlightOptions);
        const instituteLevel = filterOptions?.instituteLevel;
        const groupFilters = [
            { ids: filterOptions?.instituteGroupId, parameter: 'includedInstituteGroups', predicate: 'IS NOT NULL' },
            { ids: filterOptions?.notInstituteGroupId, parameter: 'excludedInstituteGroups', predicate: 'IS NULL' },
        ];
        for (const { ids } of groupFilters) {
            if (ids !== undefined && (instituteLevel === undefined || !Array.isArray(ids)
                || ids.some(id => id !== null && (!Number.isInteger(id) || id < 1 || id > 2147483647)))) {
                throw createInvalidRequestHttpException('Institute group filters require a comparison level and valid institute IDs.');
            }
        }
        if (instituteLevel !== undefined) await this.instituteService.assertComparisonLevel(instituteLevel);
        const groupByFirstInstitute = by_entity.includes(GROUP.INSTITUTE_FIRST);
        const originalCorrespondingInstitute = by_entity.includes(GROUP.INSTITUTE_CORRESPONDING_ORIGINAL);
        const groupByCorrespondingInstitute = originalCorrespondingInstitute || by_entity.includes(GROUP.INSTITUTE_CORRESPONDING);
        const compareFirst = instituteLevel !== undefined && groupByFirstInstitute;
        const rollUpCorresponding = instituteLevel !== undefined && groupByCorrespondingInstitute && !originalCorrespondingInstitute;
        const compareCorresponding = rollUpCorresponding || (instituteLevel !== undefined && groupFilters.some(({ ids }) => ids?.length));
        const firstInstituteId = '(array_remove(tmp.institute_id, NULL))[1]';

        if (timeframe === TIMEFRAME.CURRENT_YEAR) {
            query = this.addReportingYears(query, [reporting_year]);
        } else if (timeframe === TIMEFRAME.THREE_YEAR_REPORT) {
            query = this.addReportingYears(query, [reporting_year, reporting_year - 1, reporting_year - 2]);
        } else if (timeframe === TIMEFRAME.ALL_YEARS) {
            query = this.addReportingYears(query, null);
        } else throw "no valid timeframe given"

        if (by_entity.includes(GROUP.PUB_TYPE)) {
            query = query
                .leftJoin('publication.pub_type', 'pub_type')
                .addSelect("case when pub_type.label is not null then pub_type.label else 'Unbekannt' end", 'pub_type')
                .addSelect('pub_type.id', 'pub_type_id')
                .addGroupBy('pub_type')
                .addGroupBy('pub_type.id')
                .addOrderBy('pub_type.id')
        }

        if (by_entity.includes(GROUP.PUBLISHER)) {
            query = query
                .leftJoin('publication.publisher', 'publisher')
                .addSelect("case when publisher.label is not null then publisher.label else 'Unbekannt' end", 'publisher')
                .addSelect('publisher.id', 'publisher_id')
                .addGroupBy('publisher')
                .addGroupBy('publisher.id')
                .addOrderBy('publisher.id')
        }

        if (by_entity.includes(GROUP.CONTRACT)) {
            query = query
                .leftJoin('publication.contract', 'contract')
                .addSelect("case when contract.label is not null then contract.label else 'Unbekannt' end", 'contract')
                .addSelect('contract.id', 'contract_id')
                .addGroupBy('contract')
                .addGroupBy('contract.id')
                .addOrderBy('contract.id')
        }

        if (by_entity.includes(GROUP.OA_CATEGORY)) {
            query = query
                .leftJoin('publication.oa_category', 'oa_category')
                .addSelect("case when oa_category.label is not null then oa_category.label else 'Unbekannt' end", 'oa_category')
                .addSelect('oa_category.id', 'oa_category_id')
                .addGroupBy('oa_category')
                .addGroupBy('oa_category.id')
                .addOrderBy('oa_category.id')
        }

        if (by_entity.includes(GROUP.COST_CENTER)) {
            query = this.addCostCenterJoin(query)
                .addSelect("case when cost_center.label is not null then cost_center.label else 'Unbekannt' end", 'cost_center')
                .addSelect('cost_center.id', 'cost_center_id')
                .addGroupBy('cost_center')
                .addGroupBy('cost_center.id')
                .addOrderBy('cost_center.id')
        }

        if (by_entity.includes(GROUP.GREATER_ENTITY)) {
            query = query
                .leftJoin('publication.greater_entity', 'greater_entity')
                .addSelect("case when greater_entity.label is not null then greater_entity.label else 'Unbekannt' end", 'greater_entity')
                .addSelect('greater_entity.id', 'greater_entity_id')
                .addGroupBy('greater_entity')
                .addGroupBy('greater_entity.id')
                .addOrderBy('greater_entity.id')
        }

        if (by_entity.includes(GROUP.LOCK)) {
            query = query
                .addSelect("publication.locked","locked")
                .addGroupBy('locked')
                .addOrderBy('locked')
        }

        if (groupByFirstInstitute) {
            autPubAlready = true;
            query = query
                .addSelect(compareFirst
                    ? this.comparisonLabel('first_group', 'first_institute')
                    : '(array_remove(tmp.institute, NULL))[1]', 'institute_first')
                .addSelect(compareFirst ? 'first_group.id_ancestor' : firstInstituteId, 'institute_first_id')
                .addGroupBy("institute_first")
                .addGroupBy("institute_first_id")
                .addOrderBy("institute_first")
                .addOrderBy("institute_first_id")
        }

        if (groupByCorrespondingInstitute) {
            autPubAlready = true;
            query = query
                .addSelect(rollUpCorresponding
                    ? this.comparisonLabel('corr_group', 'corr_institute')
                    : 'tmp.institute[array_position(tmp.corresponding, true)]', 'institute_corr')
                .addSelect(rollUpCorresponding ? 'corr_group.id_ancestor' : CORRESPONDING_INSTITUTE_ID, 'institute_corr_id')
                .addGroupBy("institute_corr")
                .addGroupBy("institute_corr_id")
                .addOrderBy("institute_corr")
                .addOrderBy("institute_corr_id")
        }

        if (by_entity.includes(GROUP.CORRESPONDING_ANY)) {
            autPubAlready = true;
            query = query
                .addSelect("array_position(tmp.corresponding, true) is not null", 'corresponding_any')
                .addGroupBy('corresponding_any')
                .addOrderBy('corresponding_any')
        }

        query = this.addStat(query, statistic === STATISTIC.NET_COSTS)
        const compareInstitutes = compareFirst || compareCorresponding;
        query = this.addFilter(query, autPubAlready || compareInstitutes, normalizedFilterOptions, highlightOptions, highlightInstituteIds,
            compareInstitutes || groupByCorrespondingInstitute);

        if (compareInstitutes) {
            query.addCommonTableExpression(instituteComparisonSql(':instituteLevel'), 'institute_comparison')
                .setParameter('instituteLevel', instituteLevel);
        }
        if (compareFirst) {
            query.leftJoin('institute_comparison', 'first_group', `first_group.id_descendant = ${firstInstituteId}`)
                .leftJoin('institute', 'first_institute', 'first_institute.id = first_group.id_ancestor');
        }
        if (compareCorresponding) {
            query.leftJoin('institute_comparison', 'corr_group', `corr_group.id_descendant = ${CORRESPONDING_INSTITUTE_ID}`);
            if (rollUpCorresponding) {
                query.leftJoin('institute', 'corr_institute', 'corr_institute.id = corr_group.id_ancestor');
            }
            for (const { ids, parameter, predicate } of groupFilters) {
                if (ids?.length) {
                    query.andWhere(`array_position(CAST(:${parameter} AS integer[]), corr_group.id_ancestor) ${predicate}`, { [parameter]: ids });
                }
            }
        }

        return query.getRawMany();
    }

    private comparisonLabel(groupAlias: string, instituteAlias: string): string {
        return `CASE WHEN ${groupAlias}.direct THEN ${instituteAlias}.label || ' (direkt)' ELSE ${instituteAlias}.label END`;
    }

    private cloneFilterOptions(filterOptions?: FilterOptions) {
        if (!filterOptions) return undefined;

        return {
            ...filterOptions,
            instituteId: filterOptions.instituteId ? [...filterOptions.instituteId] : undefined,
            notInstituteId: filterOptions.notInstituteId ? [...filterOptions.notInstituteId] : undefined,
            publisherId: filterOptions.publisherId ? [...filterOptions.publisherId] : undefined,
            notPublisherId: filterOptions.notPublisherId ? [...filterOptions.notPublisherId] : undefined,
            contractId: filterOptions.contractId ? [...filterOptions.contractId] : undefined,
            notContractId: filterOptions.notContractId ? [...filterOptions.notContractId] : undefined,
            costCenterId: filterOptions.costCenterId ? [...filterOptions.costCenterId] : undefined,
            notCostCenterId: filterOptions.notCostCenterId ? [...filterOptions.notCostCenterId] : undefined,
            pubTypeId: filterOptions.pubTypeId ? [...filterOptions.pubTypeId] : undefined,
            notPubTypeId: filterOptions.notPubTypeId ? [...filterOptions.notPubTypeId] : undefined,
            oaCatId: filterOptions.oaCatId ? [...filterOptions.oaCatId] : undefined,
            notOaCatId: filterOptions.notOaCatId ? [...filterOptions.notOaCatId] : undefined
        };
    }

    private async normalizeInstituteFilters(filterOptions?: FilterOptions) {
        const normalizedFilterOptions = this.cloneFilterOptions(filterOptions);
        if (!normalizedFilterOptions) return normalizedFilterOptions;

        for (const [subtreeKey, directKey] of [
            ['instituteId', 'directInstituteId'],
            ['notInstituteId', 'notDirectInstituteId'],
        ] as const) {
            const subtreeIds = normalizedFilterOptions[subtreeKey];
            const directIds = normalizedFilterOptions[directKey];
            if (directIds !== undefined && (!Array.isArray(directIds)
                || directIds.some(id => !Number.isInteger(id) || id < 1 || id > 2147483647))) {
                throw createInvalidRequestHttpException('Direct institute filters require valid institute IDs.');
            }
            if (subtreeIds === undefined && !directIds?.length) continue;

            const expandedIds = subtreeIds === undefined ? [] : await this.instituteService.findInstituteIdsIncludingSubInstitutes(
                subtreeIds.filter((id): id is number => typeof id === 'number'),
            );
            const ids: (number | null)[] = [...new Set([...expandedIds, ...(directIds ?? [])])];
            if (subtreeIds?.some(id => id == null)) ids.push(null);
            normalizedFilterOptions[subtreeKey] = ids;
        }

        return normalizedFilterOptions;
    }

    private async resolveHighlightInstituteIds(highlightOptions?: HighlightOptions) {
        const instituteId = highlightOptions?.instituteId as number | number[] | null | undefined;
        if (instituteId === undefined) return undefined;
        if (instituteId === null) return null;

        const instituteIds = (Array.isArray(instituteId) ? instituteId : [instituteId]).filter((id): id is number => typeof id === 'number');
        if (instituteIds.length === 0) return null;

        return this.instituteService.findInstituteIdsIncludingSubInstitutes(instituteIds);
    }

    addReportingYears(query: SelectQueryBuilder<Publication>, reporting_years: number[]) {
        const field = "(CASE WHEN pub_date is not null THEN extract('Year' from pub_date at time zone 'UTC') ELSE " +
            "(CASE WHEN pub_date_print is not null THEN extract('Year' from pub_date_print at time zone 'UTC') ELSE " +
            "(CASE WHEN pub_date_accepted is not null THEN extract('Year' from pub_date_accepted at time zone 'UTC') ELSE " +
            "(CASE WHEN pub_date_submitted is not null THEN extract('Year' from pub_date_submitted at time zone 'UTC') ELSE null END) END) END) END)"
        query = query.select(field + "::int", "pub_year")
        query = query.groupBy("pub_year")
        if (reporting_years && reporting_years.length > 0) {
            query = query.where(`${field}::int IN (:...reportingYears)`, { reportingYears: reporting_years })
        }
        query = query.orderBy("pub_year")
        return query;
    }

    addStat(query: SelectQueryBuilder<Publication>, costs: boolean) {
        if (!costs) query = query.addSelect('count(distinct publication.id)::int as value')
        else query = addInvoiceAmounts(this.addInvoiceJoin(query))
            .addSelect("sum(COALESCE(invoice_amounts.gross_amount, 0)) as value")
        return query//.orderBy('value', 'DESC');
    }

    addFilter(query: SelectQueryBuilder<Publication>, autPubAlready: boolean, filterOptions?: FilterOptions, highlightOptions?: HighlightOptions, highlightInstituteIds?: number[] | null, orderedAuthorships = false) {
        let autPub = autPubAlready;
        let innerJoin = false;
        const filterByCorrespondingInstitute = filterOptions?.instituteAssignment === 'corresponding';

        if (filterOptions?.corresponding) {
            innerJoin = true;
            autPub = true;
            query = query.andWhere('array_position(corresponding, true) is not null')
        } else if (filterOptions?.corresponding === false) {
            innerJoin = true;
            autPub = true;
            query = query.andWhere('array_position(corresponding, true) is null')
        }
        if (filterOptions?.locked) {
            query = query.andWhere('publication.locked = :lock', { lock: true })
        } else if (filterOptions?.locked === false) {
            query = query.andWhere('publication.locked = :lock', { lock: false })
        }
        if (filterByCorrespondingInstitute) {
            for (const [key, predicate] of [['instituteId', 'IS NOT NULL'], ['notInstituteId', 'IS NULL']] as const) {
                const ids = filterOptions[key];
                if (ids?.length) {
                    autPub = true;
                    query.andWhere(`array_position(CAST(:${key} AS integer[]), ${CORRESPONDING_INSTITUTE_ID}) ${predicate}`, { [key]: ids });
                }
            }
        }
        if (!filterByCorrespondingInstitute && filterOptions?.instituteId !== undefined) {
            autPub = true;
            innerJoin = true;
            if (filterOptions.instituteId.findIndex(e => e === null) !== -1) {
                filterOptions.instituteId = filterOptions.instituteId.filter(e => e != null);
                query = query.andWhere('(array_length(array_remove(institute_id, NULL), 1) is null or array_length(institute_id, 1) > array_length(array_remove(institute_id, NULL), 1))')
            }
            if (filterOptions.instituteId.length > 0) query = query.andWhere('tmp.institute_id::integer[] && ARRAY[:...instituteId]::integer[]', { instituteId: filterOptions.instituteId })
        }
        if (!filterByCorrespondingInstitute && filterOptions?.notInstituteId !== undefined) {
            autPub = true;
            //innerJoin = true;
            if (filterOptions.notInstituteId.findIndex(e => e === null) !== -1) {
                filterOptions.notInstituteId = filterOptions.notInstituteId.filter(e => e != null);
                query = query.andWhere('array_length(institute_id, 1) = array_length(array_remove(institute_id, NULL), 1)')
            }
            if (filterOptions.notInstituteId.length > 0) query = query.andWhere('NOT (tmp.institute_id::integer[] && ARRAY[:...notInstituteId]::integer[])', { notInstituteId: filterOptions.notInstituteId })
        }
        let where = "";
        if (filterOptions?.publisherId !== undefined) {
            if (filterOptions.publisherId.findIndex(e => e === null) !== -1) {
                filterOptions.publisherId = filterOptions.publisherId.filter(e => e != null);
                where='(publication."publisherId" IS NULL';
            }
            if (filterOptions.publisherId.length > 0) {
                if (where) where+=' OR publication."publisherId" IN (:...publisherId))'
                else where = 'publication."publisherId" IN (:...publisherId)'
            } else where = where.substring(1,where.length)
            query = query.andWhere(where, { publisherId: filterOptions.publisherId })
        }
        if (filterOptions?.notPublisherId !== undefined) {
            if (filterOptions.notPublisherId.findIndex(e => e === null) !== -1) {
                filterOptions.notPublisherId = filterOptions.notPublisherId.filter(e => e != null);
                query = query.andWhere('publication."publisherId" IS NOT NULL')
            }
            if (filterOptions.notPublisherId.length > 0) query = query.andWhere('(publication."publisherId" NOT IN (:...notPublisherId) OR publication."publisherId" IS NULL)', { notPublisherId: filterOptions.notPublisherId })
        }
        where = "";
        if (filterOptions?.contractId !== undefined) {
            if (filterOptions.contractId.findIndex(e => e === null) !== -1) {
                filterOptions.contractId = filterOptions.contractId.filter(e => e != null);
                where = '(publication."contractId" IS NULL'
            }
            if (filterOptions.contractId.length > 0) {
                if (where) where+=' OR publication."contractId" IN (:...contractId))'
                else where='publication."contractId" IN (:...contractId)'
            } else where = where.substring(1,where.length)
            query = query.andWhere(where, { contractId: filterOptions.contractId })
        }
        if (filterOptions?.notContractId !== undefined) {
            if (filterOptions.notContractId.findIndex(e => e === null) !== -1) {
                filterOptions.notContractId = filterOptions.notContractId.filter(e => e != null);
                query = query.andWhere('publication."contractId" IS NOT NULL')
            }
            if (filterOptions.notContractId.length > 0) query = query.andWhere('(publication."contractId" NOT IN (:...notContractId) OR publication."contractId" IS NULL)', { notContractId: filterOptions.notContractId })
        }
        where = "";
        if (filterOptions?.costCenterId !== undefined) {
            query = this.addCostCenterJoin(query);
            if (filterOptions.costCenterId.findIndex(e => e === null) !== -1) {
                filterOptions.costCenterId = filterOptions.costCenterId.filter(e => e != null);
                where = '(cost_center.id IS NULL'
            }
            if (filterOptions.costCenterId.length > 0) {
                if (where) where+=' OR cost_center.id IN (:...costCenterId))'
                else where='cost_center.id IN (:...costCenterId)'
            } else where = where.substring(1,where.length)
            query = query.andWhere(where, { costCenterId: filterOptions.costCenterId })
        }
        if (filterOptions?.notCostCenterId !== undefined) {
            if (filterOptions.notCostCenterId.findIndex(e => e === null) !== -1) {
                filterOptions.notCostCenterId = filterOptions.notCostCenterId.filter(e => e != null);
                query = query.andWhere(
                    'EXISTS (SELECT 1 FROM invoice included_invoice WHERE included_invoice."publicationId" = publication.id AND included_invoice."costCenterId" IS NOT NULL)'
                )
                query = query.andWhere(
                    'NOT EXISTS (SELECT 1 FROM invoice excluded_invoice WHERE excluded_invoice."publicationId" = publication.id AND excluded_invoice."costCenterId" IS NULL)'
                )
            }
            if (filterOptions.notCostCenterId.length > 0) query = query.andWhere(
                'NOT EXISTS (SELECT 1 FROM invoice excluded_invoice WHERE excluded_invoice."publicationId" = publication.id AND excluded_invoice."costCenterId" IN (:...notCostCenterId))',
                { notCostCenterId: filterOptions.notCostCenterId }
            )
        }
        where = "";
        if (filterOptions?.pubTypeId !== undefined) {
            if (filterOptions.pubTypeId.findIndex(e => e === null) !== -1) {
                filterOptions.pubTypeId = filterOptions.pubTypeId.filter(e => e != null);
                where = '(publication."pubTypeId" IS NULL'
            }
            if (filterOptions.pubTypeId.length > 0) {
                if (where) where+=' OR publication."pubTypeId" IN (:...pubTypeId))'
                else where='publication."pubTypeId" IN (:...pubTypeId)'
            } else where = where.substring(1,where.length)
            query = query.andWhere(where, { pubTypeId: filterOptions.pubTypeId })
        }
        if (filterOptions?.notPubTypeId !== undefined) {
            if (filterOptions.notPubTypeId.findIndex(e => e === null) !== -1) {
                filterOptions.notPubTypeId = filterOptions.notPubTypeId.filter(e => e != null);
                query = query.andWhere('publication."pubTypeId" IS NOT NULL')
            }
            if (filterOptions.notPubTypeId.length > 0) query = query.andWhere('(publication."pubTypeId" NOT IN (:...notPubTypeId) OR publication."pubTypeId" IS NULL)', { notPubTypeId: filterOptions.notPubTypeId })
        }
        where = "";
        if (filterOptions?.oaCatId !== undefined) {
            if (filterOptions.oaCatId.findIndex(e => e === null) !== -1) {
                filterOptions.oaCatId = filterOptions.oaCatId.filter(e => e != null);
                where = '(publication."oaCategoryId" IS NULL'
            }
            if (filterOptions.oaCatId.length > 0) {
                if (where) where+=' OR publication."oaCategoryId" IN (:...oaCatId))'
                else where='publication."oaCategoryId" IN (:...oaCatId)'
            } else where = where.substring(1,where.length)
            query = query.andWhere(where, { oaCatId: filterOptions.oaCatId })
        }
        if (filterOptions?.notOaCatId !== undefined) {
            if (filterOptions.notOaCatId.findIndex(e => e === null) !== -1) {
                filterOptions.notOaCatId = filterOptions.notOaCatId.filter(e => e != null);
                query = query.andWhere('publication."oaCategoryId" IS NOT NULL')
            }
            if (filterOptions.notOaCatId.length > 0) query = query.andWhere('(publication."oaCategoryId" NOT IN (:...notOaCatId) OR publication."oaCategoryId" IS NULL)', { notOaCatId: filterOptions.notOaCatId })
        }

        const highlightClauses: string[] = [];
        const highlightParameters: Record<string, unknown> = {};
        if (highlightOptions?.corresponding) {
            autPub = true;
            highlightClauses.push('array_position(corresponding, true) is not null')
        }
        if (highlightOptions?.locked) {
            autPub = true;
            highlightClauses.push('publication.locked')
        }
        if (highlightOptions?.instituteId !== undefined) {
            autPub = true;
            if (highlightInstituteIds?.length) {
                highlightClauses.push('tmp.institute_id::integer[] && ARRAY[:...highlightInstituteIds]::integer[]');
                highlightParameters.highlightInstituteIds = highlightInstituteIds;
            }
            else highlightClauses.push('(array_length(array_remove(tmp.institute_id, NULL), 1) is null or array_length(tmp.institute_id, 1) > array_length(array_remove(tmp.institute_id, NULL), 1))')
        }
        if (highlightOptions?.publisherId !== undefined) {
            this.addHighlightIdClause(
                highlightClauses,
                highlightParameters,
                'publication."publisherId"',
                'highlightPublisherId',
                highlightOptions.publisherId
            );
        }
        if (highlightOptions?.contractId !== undefined) {
            this.addHighlightIdClause(
                highlightClauses,
                highlightParameters,
                'publication."contractId"',
                'highlightContractId',
                highlightOptions.contractId
            );
        }
        if (highlightOptions?.costCenterId !== undefined) {
            query = this.addCostCenterJoin(query);
            this.addHighlightIdClause(
                highlightClauses,
                highlightParameters,
                'cost_center.id',
                'highlightCostCenterId',
                highlightOptions.costCenterId
            );
        }
        if (highlightOptions?.pubTypeId !== undefined) {
            this.addHighlightIdClause(
                highlightClauses,
                highlightParameters,
                'publication."pubTypeId"',
                'highlightPubTypeId',
                highlightOptions.pubTypeId
            );
        }
        if (highlightOptions?.oaCatId !== undefined) {
            this.addHighlightIdClause(
                highlightClauses,
                highlightParameters,
                'publication."oaCategoryId"',
                'highlightOaCatId',
                highlightOptions.oaCatId
            );
        }

        if (highlightClauses.length > 0) {
            query = query
                .addSelect(`count(distinct CASE WHEN ${highlightClauses.join(' AND ')} THEN publication.id ELSE NULL END)`, 'highlight')
                .setParameters(highlightParameters);
        }

        if (autPub) {
            const authorships = orderedAuthorships || filterByCorrespondingInstitute
                ? (subQuery: SelectQueryBuilder<Publication>) => this.autPubSubQuery(subQuery, true)
                : this.autPubSubQuery;
            if (!innerJoin) query = query
                .leftJoin(authorships, 'tmp', 'tmp.p_id = publication.id')
            else query = query
                .innerJoin(authorships, 'tmp', 'tmp.p_id = publication.id')
        }

        return query;
    }

    private addHighlightIdClause(
        highlightClauses: string[],
        highlightParameters: Record<string, unknown>,
        field: string,
        parameterName: string,
        value?: number | null,
    ) {
        if (value !== undefined && value !== null) {
            highlightClauses.push(`${field} = :${parameterName}`);
            highlightParameters[parameterName] = value;
            return;
        }

        highlightClauses.push(`${field} IS NULL`);
    }
    
    private addInvoiceJoin(query: SelectQueryBuilder<Publication>) {
        if (this.hasAlias(query, 'invoice')) return query;
        return query.leftJoin("publication.invoices", "invoice");
    }

    private addCostCenterJoin(query: SelectQueryBuilder<Publication>) {
        query = this.addInvoiceJoin(query);
        if (this.hasAlias(query, 'cost_center')) return query;
        return query.leftJoin("invoice.cost_center", "cost_center");
    }

    private hasAlias(query: SelectQueryBuilder<Publication>, alias: string) {
        return query.expressionMap.mainAlias?.name === alias
            || query.expressionMap.joinAttributes.some(join => join.alias.name === alias);
    }
}
