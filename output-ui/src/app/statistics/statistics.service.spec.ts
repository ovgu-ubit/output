import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { GROUP, STATISTIC, TIMEFRAME } from '@output/interfaces';
import { RuntimeConfigService } from '../services/runtime-config.service';
import { StatisticsService } from './statistics.service';

describe('StatisticsService', () => {
    it('requests locked yearly statistics as net costs when cost mode is enabled', () => {
        const post = vi.fn().mockReturnValue(of([{ locked: true, value: 12 }]));
        const http = { post } as Pick<HttpClient, 'post'> as HttpClient;
        const runtimeConfigService = {
            getValue: vi.fn().mockReturnValue('http://api/')
        } as unknown as RuntimeConfigService;
        const service = new StatisticsService(http, runtimeConfigService);

        service.locked(2025, true, { locked: true }).subscribe();

        expect(post).toHaveBeenCalledWith('http://api/statistics/publication_statistic', {
            year: 2025,
            statistic: STATISTIC.NET_COSTS,
            group: [GROUP.LOCK],
            timeframe: TIMEFRAME.CURRENT_YEAR,
            filterOptions: { locked: true }
        });
    });

    it('requests cost-center yearly statistics with the cost-center group', () => {
        const post = vi.fn().mockReturnValue(of([{ cost_center: 'Test', cost_center_id: 3, value: 12 }]));
        const http = { post } as Pick<HttpClient, 'post'> as HttpClient;
        const runtimeConfigService = {
            getValue: vi.fn().mockReturnValue('http://api/')
        } as unknown as RuntimeConfigService;
        const service = new StatisticsService(http, runtimeConfigService);

        service.costCenter(2025, false, { costCenterId: [3] }).subscribe();

        expect(post).toHaveBeenCalledWith('http://api/statistics/publication_statistic', {
            year: 2025,
            statistic: STATISTIC.COUNT,
            group: [GROUP.COST_CENTER],
            timeframe: TIMEFRAME.CURRENT_YEAR,
            filterOptions: { costCenterId: [3] }
        });
    });

    it('requests original corresponding institutes while preserving comparison filters', () => {
        const post = vi.fn().mockReturnValue(of([{ institute_corr: 'FMA', institute_corr_id: 3, value: '12.50' }]));
        const service = new StatisticsService({ post } as unknown as HttpClient,
            { getValue: () => 'http://api/' } as unknown as RuntimeConfigService);
        const filter = { instituteLevel: 2, instituteGroupId: [5] };

        service.instituteHierarchy(2026, true, filter).subscribe(data => {
            expect(data).toEqual([{ id: 3, institute: 'FMA', value: 12.50 }]);
        });
        expect(post).toHaveBeenCalledWith('http://api/statistics/publication_statistic', {
            year: 2026, statistic: STATISTIC.NET_COSTS, group: [GROUP.INSTITUTE_CORRESPONDING_ORIGINAL],
            timeframe: TIMEFRAME.CURRENT_YEAR, filterOptions: filter,
        });
    });
});
