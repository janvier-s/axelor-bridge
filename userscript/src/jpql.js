// Le langage est enregistré uniquement par l’éditeur autonome.
export const JPQL_LANG = 'axelor-jpql';
export const jpqlGrammar = {
  ignoreCase:true,
  tokenPostfix:'.jpql',
  tokenizer:{
    root:[
      [/\s+/, ''],
      [/--.*$/, 'comment'],
      [/\/\*/, 'comment', '@comment'],
      [/'(?:''|[^'])*(?:'|$)/, 'string'],
      [/"(?:""|[^"])*(?:"|$)/, 'string'],
      [/:[a-z_]\w*|\?\d+/, 'variable'],
      [/\b(?:select|distinct|from|as|where|join|inner|left|outer|right|fetch|on|group|by|having|order|asc|desc|and|or|not|is|null|empty|true|false|in|like|escape|between|exists|all|any|some|member|of|case|when|then|else|end|new|update|set|delete|current_date|current_time|current_timestamp)\b/, 'keyword'],
      [/[a-z_]\w*(?=\s*\()/, 'type'],
      [/[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?/, 'number'],
      [/<>|!=|<=|>=|[=<>+*/%-]/, 'operator'],
      [/[(),.]/, 'delimiter'],
      [/[a-z_]\w*/, 'identifier']
    ],
    comment:[[/\*\//,'comment','@pop'], [/[^*]+/,'comment'], [/\*/,'comment']]
  }
};

// Les espaces masquent les littéraux et les commentaires sans fusionner les mots.
function mask(query) {
  return query.replace(/'(?:''|[^'])*(?:'|$)|"(?:""|[^"])*(?:"|$)|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,' ');
}

// Ne conserver que les alias visibles au curseur, y compris ceux de la requête
// parente. Une jointure sur une relation prolonge le chemin de son alias.
export function domainPath(source,owner) {
  const start=source.lastIndexOf('<![CDATA[');
  if (start<0) return;
  const query=mask(source.slice(start+9));
  const tail=query.match(/(?<![\w$.:])([a-z_]\w*)\.((?:[a-z_]\w*\.)*)(\w*)$/i);
  if (!tail) return;
  const scopes=[new Map([['self',{name:owner,path:[]}]])];
  function lookup(key) {
    for (let i=scopes.length-1;i>=0;i--) {
      const match=scopes[i].get(key.toLowerCase());
      if (match) return match;
    }
  }
  const declarations=/[()]|\b(from|join)\s+(?:fetch\s+)?([a-z_]\w*(?:\.[a-z_]\w*)*)\s+(?:as\s+)?([a-z_]\w*)\b/gi;
  for (const match of query.slice(0,tail.index).matchAll(declarations)) {
    if (match[0]==='(') scopes.push(new Map());
    else if (match[0]===')') {
      if (scopes.length>1) scopes.pop();
    } else {
      const [,verb,entity,alias]=match;
      const [base,...path]=entity.split('.');
      const parent=verb.toLowerCase()==='join' && path.length && lookup(base);
      const type=parent ? {name:parent.name,path:[...parent.path,...path]} : {name:entity,path:[]};
      if (alias.toLowerCase()!=='self') scopes.at(-1).set(alias.toLowerCase(),type);
    }
  }
  const type=lookup(tail[1]);
  if (type?.name) return {type,trail:tail[2],prefix:tail[3]};
}
