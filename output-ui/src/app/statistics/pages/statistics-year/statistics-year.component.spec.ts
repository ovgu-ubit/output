import type { MockedObject } from "vitest";
import { ActivatedRoute } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { color } from 'echarts/core';
import type { Institute } from '@output/interfaces';
import { StatisticsService } from '../../statistics.service';
import { InstituteService } from 'src/app/services/entities/institute.service';
import { StatisticsYearComponent } from './statistics-year.component';
import { buildInstituteSunburst, type InstituteSunburstNode } from './institute-sunburst';

describe('StatisticsYearComponent', () => {
    let component: StatisticsYearComponent;
    let statService: MockedObject<Pick<StatisticsService, 'corresponding' | 'locked' | 'instituteHierarchy' | 'oaCat' | 'publisher' | 'pub_type' | 'contract' | 'costCenter'>>;
    let getInstitutes: MockedObject<Pick<InstituteService, 'getAll'>>['getAll'];

    beforeEach(() => {
        statService = {
            corresponding: vi.fn().mockName("StatisticsService.corresponding"),
            locked: vi.fn().mockName("StatisticsService.locked"),
            instituteHierarchy: vi.fn().mockName("StatisticsService.instituteHierarchy"),
            oaCat: vi.fn().mockName("StatisticsService.oaCat"),
            publisher: vi.fn().mockName("StatisticsService.publisher"),
            pub_type: vi.fn().mockName("StatisticsService.pub_type"),
            contract: vi.fn().mockName("StatisticsService.contract"),
            costCenter: vi.fn().mockName("StatisticsService.costCenter")
        };

        statService.corresponding.mockReturnValue(of([{ corresponding: true, value: 1000 }]));
        statService.locked.mockReturnValue(of([{ locked: true, value: 400 }]));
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
        const instituteService = { getAll: getInstitutes } as unknown as InstituteService;
        component = new StatisticsYearComponent(route, statService as unknown as StatisticsService, snackBar as unknown as MatSnackBar, instituteService);
        component.year = 2025;
    });

    it('passes cost mode to locked statistics', () => {
        component.loadData(true);

        expect(statService.locked).toHaveBeenCalledWith(2025, true, component.filter);
    });

    it('filters every chart by the displayed corresponding institute and supports right-click exclusions', () => {
        component.filter = { locked: true };
        const preventDefault = vi.fn();
        const branch = { seriesType: 'sunburst', data: { instituteId: 3, fullName: 'Fakultät für Mathematik' } };
        const child = { seriesType: 'sunburst', data: { instituteId: 5, fullName: 'Institut für Analysis' },
            event: { event: { preventDefault } } };
        component.onChartClick(branch);
        for (const request of Object.values(statService)) {
            expect(request).toHaveBeenLastCalledWith(2025, false, { instituteAssignment: 'corresponding', instituteId: [3], locked: true });
        }

        component.onChartContextMenu(child);
        expect(preventDefault).toHaveBeenCalled();
        for (const request of Object.values(statService)) {
            expect(request).toHaveBeenLastCalledWith(2025, false, {
                instituteAssignment: 'corresponding', instituteId: [3], notInstituteId: [5], locked: true,
            });
        }
        component.removeFilter(component.filterChips.find(chip => chip.key === 'notInstituteId'));
        expect(statService.instituteHierarchy).toHaveBeenLastCalledWith(2025, false, {
            instituteAssignment: 'corresponding', instituteId: [3], locked: true,
        });
        component.removeFilter(component.filterChips.find(chip => chip.key === 'instituteId'));
        expect(statService.instituteHierarchy).toHaveBeenLastCalledWith(2025, false, { locked: true });
    });

    it('applies the exact institute when the direct segment is clicked', () => {
        const subtree = { seriesType: 'sunburst', data: { instituteId: 3, fullName: 'FMA' } };
        const direct = { seriesType: 'sunburst', data: { instituteId: 3, direct: true, fullName: 'FMA (direkt)' } };
        component.onChartClick(subtree);
        component.onChartClick(direct);

        expect(statService.publisher).toHaveBeenLastCalledWith(2025, false, {
            instituteAssignment: 'corresponding', directInstituteId: [3],
        });
        expect(component.filterChips).toEqual([{ key: 'directInstituteId', text: 'Institut: FMA (direkt)' }]);

        component.onChartContextMenu(direct);
        expect(statService.publisher).toHaveBeenLastCalledWith(2025, false, {
            instituteAssignment: 'corresponding', directInstituteId: [3], notDirectInstituteId: [3],
        });
        component.onChartClick({ seriesType: 'sunburst', data: { instituteId: null, fullName: 'Unbekannt' } });
        expect(statService.publisher).toHaveBeenLastCalledWith(2025, false, {
            instituteAssignment: 'corresponding', instituteId: [null], notDirectInstituteId: [3],
        });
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
        component.loadData(false);

        expect(statService.instituteHierarchy).toHaveBeenLastCalledWith(2025, false, {});
        expect(component.instituteHierarchyOptions.series[0]).toMatchObject({
            type: 'sunburst',
            nodeClick: false,
            data: [
                { id: 'institute-1', instituteId: 1, name: 'OVGU', value: 7, children: [
                    { id: 'institute-2', instituteId: 2, name: 'FMA', value: 7, children: [
                        { id: 'institute-3', instituteId: 3, value: 5 },
                        { id: 'institute-2-direct', instituteId: 2, direct: true, name: 'Direkt', value: 2 },
                    ] },
                ] },
                { id: 'unknown', instituteId: null, name: 'Unbekannt', value: 1 },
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

    it('keeps faculty colors across filters and lightens descendant and direct segments', () => {
        const root: Institute = { id: 1, label: 'OVGU' };
        const medicine: Institute = { id: 2, label: 'Fakultät für Medizin', super_institute: root };
        const group: Institute = { id: 3, label: 'OVGU ohne FME', super_institute: root };
        const maths: Institute = { id: 4, label: 'Fakultät für Mathematik', super_institute: group };
        const institute: Institute = { id: 5, label: 'Institut für Analysis', super_institute: maths };
        const department: Institute = { id: 6, label: 'Arbeitsgruppe Analysis', super_institute: institute };
        const institutes = [root, medicine, group, maths, institute, department];
        const rows = [medicine, maths, department].map(unit => ({ id: unit.id, institute: unit.label, value: 1 }));
        const [overview] = buildInstituteSunburst(institutes, rows);
        const [medicineNode, groupNode] = overview.children;
        const [mathsNode] = groupNode.children;
        const [instituteNode, directNode] = mathsNode.children;
        const [departmentNode] = instituteNode.children;

        const mathsColor = mathsNode.itemStyle.color;
        expect(mathsColor).not.toBe(medicineNode.itemStyle.color);
        expect(mathsColor).not.toBe(groupNode.itemStyle.color);
        expect(instituteNode.itemStyle.color).toBe(color.lift(mathsColor, 0.2));
        expect(departmentNode.itemStyle.color).toBe(color.lift(mathsColor, 0.4));
        expect(directNode.itemStyle.color).toBe(instituteNode.itemStyle.color);

        const [filtered] = buildInstituteSunburst(institutes, rows.slice(1));
        expect(filtered.children[0].children[0].itemStyle.color).toBe(mathsColor);
    });

    it('uses 15 distinct faculty colors before repeating the palette', () => {
        const institutes: Institute[] = Array.from({ length: 15 }, (_, index) => ({
            id: index + 1, label: `Fakultät ${index + 1}`,
        }));
        const rows = institutes.map(({ id, label }) => ({ id, institute: label, value: 1 }));
        const nodes = buildInstituteSunburst(institutes, rows);

        expect(new Set(nodes.map(node => node.itemStyle.color)).size).toBe(15);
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
