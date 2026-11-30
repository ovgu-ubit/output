import type { Institute } from '@output/interfaces';
import { color } from 'echarts/core';
import type { InstituteStatisticRow } from '../../statistics.service';

const facultyPalette = [
  '#6599d5', '#e69a5c', '#65ad96', '#bc91cf', '#d5b457',
  '#d88494', '#72b5cb', '#96b16b', '#b38d74', '#8c97d3',
  '#5cd494', '#dc6cac', '#e47464', '#44d4d4', '#e4bc8c',
];
const groupColor = '#a8b4c5';
const unknownColor = '#d2d6de';

export interface InstituteSunburstNode {
  id: string;
  instituteId: number | null;
  direct?: boolean;
  name: string;
  fullName: string;
  value: number;
  total: number;
  itemStyle?: { color: string };
  children?: InstituteSunburstNode[];
}

export function buildInstituteSunburst(institutes: Institute[], rows: InstituteStatisticRow[]): InstituteSunburstNode[] {
  const assignments = new Map(rows.map(row => [row.id, row]));
  const institutesById = new Map(institutes.filter(institute => institute.id != null).map(institute => [institute.id, institute]));
  const faculties = [...institutesById.values()]
    .filter(institute => /^(Fakultät|Faculty)\b/i.test(institute.label.trimStart()))
    .sort((left, right) => left.id - right.id);
  const facultyColors = new Map(faculties.map((institute, index) => [institute.id, facultyPalette[index % facultyPalette.length]]));
  const childrenByParent = new Map<number, Institute[]>();
  const roots: Institute[] = [];
  for (const institute of institutesById.values()) {
    const parentId = institute.super_institute?.id;
    if (parentId === institute.id || !institutesById.has(parentId)) {
      roots.push(institute);
      continue;
    }
    const siblings = childrenByParent.get(parentId) ?? [];
    siblings.push(institute);
    childrenByParent.set(parentId, siblings);
  }

  function itemStyle(baseColor: string | undefined, distance: number): InstituteSunburstNode['itemStyle'] {
    if (!baseColor) return undefined;
    return { color: distance === 0 ? baseColor : color.lift(baseColor, Math.min(0.55, distance * 0.2)) };
  }

  function buildNode(institute: Institute, inheritedColor: string | undefined, inheritedDistance: number): InstituteSunburstNode | undefined {
    const facultyColor = facultyColors.get(institute.id);
    const baseColor = facultyColor ?? inheritedColor;
    const distance = facultyColor ? 0 : inheritedDistance;
    const descendants = childrenByParent.get(institute.id) ?? [];
    const children = descendants.map(child => buildNode(child, baseColor, distance + 1)).filter(node => node !== undefined);
    const total = assignments.get(institute.id)?.value ?? 0;
    assignments.delete(institute.id);
    const id = `institute-${institute.id}`;
    const fullName = institute.label;
    const name = institute.short_label || fullName;
    const node = { id, instituteId: institute.id, name, fullName, itemStyle: itemStyle(baseColor, distance) };

    if (total !== 0 && descendants.length > 0) {
      children.push({
        id: `${id}-direct`, instituteId: institute.id, direct: true,
        name: 'Direkt', fullName: `${fullName} (direkt)`, value: Math.abs(total), total,
        itemStyle: itemStyle(baseColor, distance + 1),
      });
    }
    if (children.length === 0) {
      return total === 0 ? undefined : { ...node, value: Math.abs(total), total };
    }

    return {
      ...node, children,
      value: children.reduce((sum, child) => sum + child.value, 0),
      total: children.reduce((sum, child) => sum + child.total, 0),
    };
  }

  const neutralColor = facultyColors.size > 0 ? groupColor : undefined;
  const nodes = roots.map(root => buildNode(root, neutralColor, 0)).filter(node => node !== undefined);
  for (const { id, institute, value } of assignments.values()) {
    if (value === 0) continue;
    const fullName = institutesById.get(id)?.label || institute || 'Unbekannt';
    nodes.push({
      id: id === null ? 'unknown' : `institute-${id}`, instituteId: id,
      name: fullName, fullName, value: Math.abs(value), total: value,
      itemStyle: itemStyle(id === null ? unknownColor : facultyColors.get(id) ?? neutralColor, 0),
    });
  }
  return nodes;
}
