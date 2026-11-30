const instituteDepths = `
    SELECT id_descendant AS id, COUNT(*) FILTER (WHERE id_ancestor <> id_descendant)::integer AS depth
    FROM institute_closure
    GROUP BY id_descendant
`;

export const instituteComparisonMaxDepthSql = `SELECT MAX(depth) AS max_depth FROM (${instituteDepths}) institute_depths`;

/** A source institute belongs to exactly one group at the selected level. */
export function instituteComparisonSql(levelParameter: string): string {
    return `
        WITH depths AS (${instituteDepths})
        SELECT closure.id_descendant, closure.id_ancestor,
            ancestor.depth < ${levelParameter} AND EXISTS (
                SELECT 1 FROM institute_closure child
                WHERE child.id_ancestor = ancestor.id AND child.id_descendant <> ancestor.id
            ) AS direct
        FROM institute_closure closure
        JOIN depths source ON source.id = closure.id_descendant
        JOIN depths ancestor ON ancestor.id = closure.id_ancestor
        WHERE ancestor.depth = LEAST(source.depth, ${levelParameter})
    `;
}
