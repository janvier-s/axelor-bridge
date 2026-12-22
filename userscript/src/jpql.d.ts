export const JPQL_LANG: string;
export function domainPath(source: string, owner?: string): {
	type: {name: string; path: string[]};
	trail: string;
	prefix: string;
} | undefined;
