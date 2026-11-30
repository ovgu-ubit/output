import type { Institute } from '@output/interfaces';
import type { InstituteStatisticRow } from '../../statistics.service';

export interface InstituteSunburstNode {
  id: string;
  name: string;
  fullName: string;
  value: number;
  total: number;
  children?: InstituteSunburstNode[];
}

export function buildInstituteSunburst(institutes: Institute[], rows: InstituteStatisticRow[]): InstituteSunburstNode[] {
  const assignments = new Map(rows.map(row => [row.id, row]));
  const institutesById = new Map(institutes.filter(institute => institute.id != null).map(institute => [institute.id, institute]));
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

  function buildNode(institute: Institute): InstituteSunburstNode | undefined {
    const descendants = childrenByParent.get(institute.id) ?? [];
    const children = descendants.map(buildNode).filter(node => node !== undefined);
    const total = assignments.get(institute.id)?.value ?? 0;
    assignments.delete(institute.id);
    const id = `institute-${institute.id}`;
    const fullName = institute.label;
    const name = institute.short_label || fullName;

    if (total !== 0 && descendants.length > 0) {
      children.push({ id: `${id}-direct`, name: 'Direkt', fullName: `${fullName} (direkt)`, value: Math.abs(total), total });
    }
    if (children.length === 0) {
      return total === 0 ? undefined : { id, name, fullName, value: Math.abs(total), total };
    }

    return {
      id, name, fullName, children,
      value: children.reduce((sum, child) => sum + child.value, 0),
      total: children.reduce((sum, child) => sum + child.total, 0),
    };
  }

  const nodes = roots.map(buildNode).filter(node => node !== undefined);
  for (const { id, institute, value } of assignments.values()) {
    if (value === 0) continue;
    const fullName = institutesById.get(id)?.label || institute || 'Unbekannt';
    nodes.push({ id: id === null ? 'unknown' : `institute-${id}`, name: fullName, fullName, value: Math.abs(value), total: value });
  }
  return nodes;
}
