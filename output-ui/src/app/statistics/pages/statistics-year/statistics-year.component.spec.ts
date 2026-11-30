import type { MockedObject } from "vitest";
import { ActivatedRoute } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import type { Institute } from '@output/interfaces';
import { StatisticsService } from '../../statistics.service';
import { InstituteService } from 'src/app/services/entities/institute.service';
import { StatisticsYearComponent } from './statistics-year.component';
import type { InstituteSunburstNode } from './institute-sunburst';

describe('StatisticsYearComponent', () => {
    let component: StatisticsYearComponent;
    let statService: MockedObject<Pick<StatisticsService, 'corresponding' | 'locked' | 'institute' | 'instituteHierarchy' | 'oaCat' | 'publisher' | 'pub_type' | 'contract' | 'costCenter'>>;
    let getInstitutes: MockedObject<Pick<InstituteService, 'getAll'>>['getAll'];

    beforeEach(() => {
        statService = {
            corresponding: vi.fn().mockName("StatisticsService.corresponding"),
            locked: vi.fn().mockName("StatisticsService.locked"),
            institute: vi.fn().mockName("StatisticsService.institute"),
            instituteHierarchy: vi.fn().mockName("StatisticsService.instituteHierarchy"),
            oaCat: vi.fn().mockName("StatisticsService.oaCat"),
            publisher: vi.fn().mockName("StatisticsService.publisher"),
            pub_type: vi.fn().mockName("StatisticsService.pub_type"),
            contract: vi.fn().mockName("StatisticsService.contract"),
            costCenter: vi.fn().mockName("StatisticsService.costCenter")
        };

        statService.corresponding.mockReturnValue(of([{ corresponding: true, value: 1000 }]));
        statService.locked.mockReturnValue(of([{ locked: true, value: 400 }]));
        statService.institute.mockReturnValue(of([]));
        statService.instituteHierarchy.mockReturnValue(of([]));
        statService.oaCat.mockReturnValue(of([]));
        statService.publisher.mockReturnValue(of([]));
        statService.pub_type.mockReturnValue(of([]));
        statService.contract.mockReturnValue(of([]));
        statService.costCenter.mockReturnValue(of([]));

        const route = {
            snapshot: {
                paramMap: {
                    get: () => '2025'
                }
            }
        } as unknown as ActivatedRoute;
        const snackBar = {
            open: vi.fn().mockName("MatSnackBar.open")
        };

        getInstitutes = vi.fn<InstituteService['getAll']>().mockReturnValue(of([]));
        const instituteService = { getComparisonLevels: () => of([0, 1, 2, 3]), getAll: getInstitutes } as unknown as InstituteService;
        component = new StatisticsYearComponent(route, statService as unknown as StatisticsService, snackBar as unknown as MatSnackBar, instituteService);
        component.year = 2025;
    });

    it('passes cost mode to locked statistics', () => {
        component.loadData(true);

        expect(statService.locked).toHaveBeenCalledWith(2025, true, component.filter);
    });

    it('filters every chart by the selected comparison group and resets it when the level changes', () => {
        component.filter = { locked: true };
        statService.institute.mockReturnValue(of([{ id: 1, institute: 'OVGU (direkt)', value: 2 }]));
        component.setInstituteLevel(2);

        expect(statService.institute).toHaveBeenLastCalledWith(2025, false, { instituteLevel: 2, locked: true });
        expect(statService.publisher).toHaveBeenLastCalledWith(2025, false, { locked: true });
        expect(statService.instituteHierarchy).toHaveBeenLastCalledWith(2025, false, { locked: true });
        component.applyFilter('Institut', 'OVGU (direkt)');
        expect(statService.publisher).toHaveBeenLastCalledWith(2025, false, {
            instituteLevel: 2, instituteGroupId: [1], locked: true,
        });
        expect(statService.instituteHierarchy).toHaveBeenLastCalledWith(2025, false, {
            instituteLevel: 2, instituteGroupId: [1], locked: true,
        });
        component.applyAntiFilter('Institut', 'Unbekannt');
        expect(statService.publisher).toHaveBeenLastCalledWith(2025, false, {
            instituteLevel: 2, instituteGroupId: [1], notInstituteGroupId: [null], locked: true,
        });

        component.setInstituteLevel(1);
        expect(component.filterChips).toEqual([]);
        expect(statService.institute).toHaveBeenLastCalledWith(2025, false, { instituteLevel: 1, locked: true });
        expect(statService.publisher).toHaveBeenLastCalledWith(2025, false, { locked: true });
    });

    it('builds a separate sunburst with children, direct assignments and unassigned publications', () => {
        const root: Institute = { id: 1, label: 'Universität', short_label: 'OVGU' };
        const math: Institute = { id: 2, label: 'Fakultät für Mathematik', short_label: 'FMA', super_institute: root };
        const analysis: Institute = { id: 3, label: 'Institut für Analysis', super_institute: math };
        getInstitutes.mockReturnValue(of([analysis, root, math, { id: 4, label: 'Ohne Werte', super_institute: math }]));
        statService.instituteHierarchy.mockReturnValue(of([
            { id: 2, institute: math.label, value: 2 },
            { id: 3, institute: analysis.label, value: 5 },
            { id: null, institute: null, value: 1 },
        ]));
        component.setInstituteLevel(1);

        expect(statService.institute).toHaveBeenLastCalledWith(2025, false, { instituteLevel: 1 });
        expect(statService.instituteHierarchy).toHaveBeenLastCalledWith(2025, false, {});
        expect(component.instituteHierarchyOptions.series[0]).toMatchObject({
            type: 'sunburst',
            nodeClick: 'rootToNode',
            data: [
                { id: 'institute-1', name: 'OVGU', value: 7, children: [
                    { id: 'institute-2', name: 'FMA', value: 7, children: [
                        { id: 'institute-3', value: 5 },
                        { id: 'institute-2-direct', name: 'Direkt', value: 2 },
                    ] },
                ] },
                { id: 'unknown', name: 'Unbekannt', value: 1 },
            ],
        });
    });

    it('uses positive segment sizes for credits and reports signed totals in the tooltip', () => {
        const root: Institute = { id: 1, label: 'Universität' };
        getInstitutes.mockReturnValue(of([root, { id: 2, label: 'Institut', super_institute: root }]));
        statService.instituteHierarchy.mockReturnValue(of([
            { id: 1, institute: root.label, value: 30 },
            { id: 2, institute: 'Institut', value: -10 },
        ]));
        component.loadData(true);

        const options = component.instituteHierarchyOptions;
        const [node] = options.series[0].data;
        const tooltip = options.tooltip as { formatter: (params: { data: InstituteSunburstNode }) => string };
        expect(component.instituteHierarchyUsesAbsoluteCosts).toBe(true);
        expect(node).toMatchObject({ value: 40, total: 20 });
        expect(tooltip.formatter({ data: node.children[0] })).toMatch(/-10,00\s*€/);
        expect(tooltip.formatter({ data: node })).toMatch(/20,00\s*€/);
    });

    it('shows euro values in boolean chart tooltips during cost mode', () => {
        component.correspondingData = [{ name: 'Corresponding', value: 1000 }];
        component.lockedData = [{ name: 'Gesperrt', value: 400 }];
        component.costs = true;

        (component as any).refreshChartOptions();

        const correspondingTooltip = ((component.eChartOptions as any).tooltip.formatter({
            name: 'Corresponding',
            value: 1000,
            percent: 100,
            color: '#000000'
        })) as string;
        const lockedTooltip = ((component.eChartOptionsLocked as any).tooltip.formatter({
            name: 'Gesperrt',
            value: 400,
            percent: 100,
            color: '#000000'
        })) as string;

        expect(correspondingTooltip).toContain('1.000 €');
        expect(lockedTooltip).toContain('400 €');
    });
});
