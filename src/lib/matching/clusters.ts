/**
 * Informal friend groups, found from mutual connections alone. Pure and
 * independent of any AI or database.
 *
 * A group is a set of people knitted together by triangles (A–B, B–C and A–C
 * all connected): two triangles belong to the same group when they share a
 * connection. A long chain of acquaintances (A–B–C–D…) is not a group, which
 * a plain connected-components search would wrongly call one.
 */
export function friendClusters(edges: [string, string][], opts: { min?: number; max?: number } = {}): string[][] {
  const min = opts.min ?? 3;
  const max = opts.max ?? 8;
  const adj = new Map<string, Set<string>>();
  for (const [a, b] of edges) {
    if (a === b) continue;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      if (!adj.has(x)) adj.set(x, new Set());
      adj.get(x)!.add(y);
    }
  }

  // Every triangle once, as sorted ids.
  const triangles: [string, string, string][] = [];
  const nodes = [...adj.keys()].sort();
  for (const a of nodes) {
    for (const b of adj.get(a)!) {
      if (b <= a) continue;
      for (const c of adj.get(b)!) {
        if (c <= b || !adj.get(a)!.has(c)) continue;
        triangles.push([a, b, c]);
      }
    }
  }

  // Union triangles that share an edge.
  const parent = triangles.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const byEdge = new Map<string, number>();
  triangles.forEach((t, i) => {
    for (const e of [`${t[0]}|${t[1]}`, `${t[0]}|${t[2]}`, `${t[1]}|${t[2]}`]) {
      const j = byEdge.get(e);
      if (j === undefined) byEdge.set(e, i);
      else parent[find(i)] = find(j);
    }
  });
  const groups = new Map<number, Set<string>>();
  triangles.forEach((t, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, new Set());
    t.forEach((x) => groups.get(root)!.add(x));
  });

  return [...groups.values()]
    .map((g) => [...g].sort())
    .filter((g) => g.length >= min && g.length <= max)
    .sort((x, y) => y.length - x.length || x[0].localeCompare(y[0]));
}
