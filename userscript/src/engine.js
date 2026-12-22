const GROOVY_LANG = 'groovy';
const ACTION_XML_LANG = 'axelor-action-xml';

// ---------------------------------------------------------------------------
// Groovy Monarch grammar (Monaco ships no Groovy language).
// ---------------------------------------------------------------------------
const GROOVY_KEYWORDS = [
  'abstract', 'as', 'assert', 'break', 'case', 'catch', 'class', 'const',
  'continue', 'def', 'default', 'do', 'else', 'enum', 'extends', 'final',
  'finally', 'for', 'goto', 'if', 'implements', 'import', 'in', 'instanceof',
  'interface', 'native', 'new', 'package', 'permits', 'private', 'protected',
  'public', 'record', 'return', 'sealed', 'static', 'strictfp', 'super',
  'switch', 'synchronized', 'threadsafe', 'throw', 'throws', 'trait',
  'transient', 'try', 'var', 'volatile', 'while', 'yield',
];

const GROOVY_LITERALS = ['true', 'false', 'null'];

const GROOVY_TYPES = [
  'boolean', 'byte', 'char', 'double', 'float', 'int', 'long', 'short', 'void',
];

// Les mêmes règles guident la coloration et les suggestions XML.
// Une transition remplace l'état courant sans empiler les balises.
const attrs = [
  [/\s+/, ''],
  [/"/, 'attribute.value', 'dq'],
  [/'/, 'attribute.value', 'sq'],
  [/[\w:.-]+/, 'attribute.name'],
  [/=/, 'delimiter'],
  [/\/>/, 'delimiter', 'root']
];
const rules = {
  root: [
    [/<!--/, 'comment', 'comment'],
    [/<!\[CDATA\[/, 'delimiter.cdata', 'plain'],
    [/<script(?=[\s/>]|$)/, 'tag', 'script'],
    [/<[!?\/]?[\w:.-]+/, 'tag', 'tag'],
    [/&[\w#]+;/, 'string.escape'],
    [/[^<&]+/, '']
  ],
  tag: [...attrs, [/\??>/, 'delimiter', 'root']],
  script: [
    [/language\s*=\s*(?:"groovy"|'groovy')/, 'attribute.value', 'groovyTag'],
    ...attrs, [/>/, 'delimiter', 'other']
  ],
  groovyTag: [...attrs, [/>/, 'delimiter', 'body']],
  body: [
    [/<!\[CDATA\[/, 'delimiter.cdata', 'groovy'],
    [/<!--/, 'comment', 'comment'],
    [/<\/script\s*>/, 'tag', 'root'],
    [/[^<]+/, '']
  ],
  other: [
    [/<!\[CDATA\[/, 'delimiter.cdata', 'plain'],
    [/<!--/, 'comment', 'comment'],
    [/<\/script\s*>/, 'tag', 'root'],
    [/[^<]+/, '']
  ],
  groovy: [[/\]\]>/, 'delimiter.cdata', 'body']],
  plain: [[/\]\]>/, 'delimiter.cdata', 'back'], [/[^\]]+/, 'string']],
  comment: [[/-->/, 'comment', 'back'], [/[^-]+/, 'comment']],
  dq: [[/"/, 'attribute.value', 'back'], [/[^"]+/, 'attribute.value']],
  sq: [[/'/, 'attribute.value', 'back'], [/[^']+/, 'attribute.value']]
};
const nested = new Set(['plain','comment','dq','sq']);
const tokenizer = {};
const scanners = {};
const embedded = {groovy:GROOVY_LANG};
function compileState(state,entries) {
  tokenizer[state] = entries.map(([re, token, to]) => {
    if (!to) return [re, token];
    const a = { token };
    if (to === 'back' || embedded[state]) a.next = '@pop';
    else if (nested.has(to) || embedded[to]) a.next = '@' + to;
    else a.switchTo = '@' + to;
    if (embedded[to]) a.nextEmbedded = embedded[to];
    if (embedded[state]) a.nextEmbedded = '@pop';
    return [re, a];
  });
  scanners[state] = entries.map(([re,,to]) => [new RegExp(re.source,'iy'), to]);
}

for (const [state,entries] of Object.entries(rules)) compileState(state,entries);

// Les deux scripts utilisent les mêmes états pour reconnaître les blocs CDATA.
export function enableEditorLanguages(jpqlLanguage) {
  embedded.javascript='javascript';
  compileState('script',[
    [/language\s*=\s*(?:"(?:js|javascript)"|'(?:js|javascript)')/, 'attribute.value', 'javascriptTag'],
    ...rules.script
  ]);
  compileState('javascriptTag',[...attrs,[/>/,'delimiter','javascriptBody']]);
  compileState('javascriptBody',[
    [/<!\[CDATA\[/,'delimiter.cdata','javascript'],
    ...rules.body.slice(1)
  ]);
  compileState('javascript',[[/\]\]>/,'delimiter.cdata','javascriptBody']]);

  embedded.jpql=jpqlLanguage;
  compileState('root',[[/<(?:[\w.-]+:)?domain(?=[\s/>]|$)/, 'tag', 'domainTag'],...rules.root]);
  compileState('domainTag',[...attrs,[/>/,'delimiter','domainBody']]);
  compileState('domainBody',[
    [/<!\[CDATA\[/,'delimiter.cdata','jpql'],
    [/<!--/,'comment','comment'],
    [/<\/(?:[\w.-]+:)?domain\s*>/,'tag','root'],
    [/[^<]+/,'']
  ]);
  compileState('jpql',[[/\]\]>/,'delimiter.cdata','domainBody']]);
}

// Index par ligne. Après une modification, arrêter dès que l'état
// transmis à la ligne suivante redevient identique.
const indexes = new WeakMap();
function scan(text, input) {
  let [state, parent] = input.split(':');
  let pos = 0, found = false;
  const marks = [[0,state]];
  while (pos < text.length) {
    if (embedded[state]) {
      const start = pos;
      pos = text.indexOf(']]>',pos);
      if (!found && /\S/.test(text.slice(start,pos<0 ? text.length : pos))) found = true;
      if (pos < 0) break;
    }
    let matched = false;
    for (const [re,to] of scanners[state]) {
      re.lastIndex = pos;
      if (!re.test(text)) continue;
      if (state === 'body' && !to && /\S/.test(text.slice(pos,re.lastIndex))) found = true;
      pos = re.lastIndex;
      matched = true;
      if (to) {
        if (nested.has(to)) parent = state;
        if (to === 'back') { state = parent; parent = ''; }
        else state = to;
        marks.push([pos,state]);
      }
      break;
    }
    if (!matched) pos++;
  }
  return {input, end:parent ? state + ':' + parent : state, marks, found};
}

function index(model) {
  let idx = indexes.get(model);
  if (!idx) {
    idx = {rows:[], first:1, last:Infinity, count:0};
    indexes.set(model,idx);
  }
  if (!idx.first) return idx;
  const n = model.getLineCount();
  if (idx.rows.length > n) {
    for (const old of idx.rows.splice(n)) if (old?.found) idx.count--;
  }
  for (let i=idx.first-1; i<n; i++) {
    const input = idx.rows[i-1]?.end || 'root';
    const old = idx.rows[i];
    if (i+1 > idx.last && old?.input === input) break;
    const row = scan(model.getLineContent(i+1),input);
    idx.count += Number(row.found) - Number(old?.found || false);
    idx.rows[i] = row;
  }
  idx.first = idx.last = 0;
  return idx;
}

function context(model,p) {
  if (model.getLanguageId() === GROOVY_LANG) return 'groovy';
  const row = index(model).rows[p.lineNumber-1];
  let state = 'root';
  for (const [offset,s] of row.marks) {
    if (offset >= p.column) break;
    state = s;
  }
  return state;
}

export function xmlTitle(model) {
  const rows=index(model).rows;
  const has=language=>rows.some(row=>row.marks.some(([,state])=>state===language));
  return ['XML',has('groovy') && 'Groovy',has('javascript') && 'JavaScript',has('jpql') && 'JPQL'].filter(Boolean).join(' + ');
}

const watched = new WeakSet();
function watch(m,model) {
  if (!model || watched.has(model)) return;
  watched.add(model);
  let timer;
  function classify() {
    if (model.isDisposed?.()) return;
    const id = model.getLanguageId();
    if (id !== 'xml' && id !== ACTION_XML_LANG) {
      indexes.delete(model);
      return;
    }
    const target = index(model).count ? ACTION_XML_LANG : 'xml';
    if (id !== target) m.editor.setModelLanguage(model,target);
  }
  model.onDidChangeContent(e => {
    if (e.isFlush || !e.changes?.length || e.changes.some(c=>c.range.startLineNumber < recent.get(model)?.line)) recent.delete(model);
    const idx = indexes.get(model);
    if (!idx) return;
    if (e.isFlush || !e.changes?.length) {
      idx.first = 1;
      idx.last = Infinity;
    } else if (e.changes.length === 1 && !idx.first) {
      const {range:r} = e.changes[0];
      const from = r.startLineNumber, removed = r.endLineNumber - from + 1;
      const added = removed + model.getLineCount() - idx.rows.length;
      idx.first = from;
      idx.last = from + added - 1;
      // Réaligner les lignes inchangées après un collage ou une suppression.
      if (added !== removed) {
        const start = from - 1;
        for (let i=start; i<start+removed; i++) if (idx.rows[i].found) idx.count--;
        idx.rows = idx.rows.slice(0,start).concat(new Array(added),idx.rows.slice(start+removed));
      }
    } else {
      for (const {range:r,text} of e.changes) {
        idx.first = Math.min(idx.first || Infinity,r.startLineNumber);
        idx.last = r.startLineNumber !== r.endLineNumber || /[\r\n]/.test(text)
          ? Infinity : Math.max(idx.last,r.endLineNumber);
      }
    }
    clearTimeout(timer);
    timer = setTimeout(classify,140);
  });
  model.onDidChangeLanguage?.(classify);
  model.onWillDispose?.(() => clearTimeout(timer));
  classify();
}

const GROOVY_SNIPPETS = [
  ['if', 'if (${1:condition}) {\n\t${2}\n}'],
  ['ife', 'if (${1:condition}) {\n\t${2}\n} else {\n\t${3}\n}'],
  ['for', 'for (${1:item} in ${2:collection}) {\n\t${3}\n}'],
  ['each', '${1:collection}.each { ${2:item} ->\n\t${3}\n}'],
  ['def', 'def ${1:name} = ${2:value}'],
  ['closure', '{ ${1:args} ->\n\t${2}\n}'],
  ['try', 'try {\n\t${1}\n} catch (${2:Exception} e) {\n\t${3}\n}'],
  ['switch', 'switch (${1:value}) {\n\tcase ${2}:\n\t\t${3}\n\t\tbreak\n\tdefault:\n\t\t${4}\n}'],
  ['repoFind','__repo__(#1).find(#2)'],
  ['repoOne','__repo__(#1).all().filter("self.#2 = ?", #3).fetchOne()'],
  ['repoList','__repo__(#1).all().filter("self.#2 = ?", #3).fetch(#4)'],
  ['repoCount','__repo__(#1).all().count()'],
  ['currentUser','$request.getUser()'],
  ['collect', '#1.collect { #2 -> #0 }'],
  ['findAll', '#1.findAll { #2 -> #0 }'],
  ['guard', 'if (!(#1)) return'],
  ['log', 'log.info("#1")'],
  ['query', '$em.createQuery("#1").getResultList()'],
  ['nativeSelect', '$em.createNativeQuery("SELECT #1 FROM #2 WHERE #3 = :param").setParameter("param", #4).getResultList()'],
  ['nativeUpdate', '$em.createNativeQuery("UPDATE #1 SET #2 = :val WHERE #3 = :crit").setParameter("val", #4).setParameter("crit", #5).executeUpdate()'],
  ['find', '$em.find(#1.class, #2)'],
  ['save', '$em.merge(#1)'],
  ['remove', '$em.remove(#1)'],
  ['setValue', '$response.setValue("#1", #2)'],
  ['setAttr', '$response.setAttr("#1", "#2", #3)'],
  ['error', '$response.setError("#1")'],
  ['notify', '$response.setNotify("#1")']
];

const xmlSnippets = [
  ['action-script','<action-script name="#1">\n\t<script language="groovy"><![CDATA[\n\t\t#0\n\t]]></script>\n</action-script>'],
  ['action-group','<action-group name="#1">\n\t<action name="#2"/>\n</action-group>'],
  ['action-attrs','<action-attrs name="#1">\n\t<attribute name="#2" for="#3" expr="#4"/>\n</action-attrs>'],
  ['action-record','<action-record name="#1" model="#2">\n\t<field name="#3" expr="#4"/>\n</action-record>'],
  ['action-view','<action-view name="#1" title="#2" model="#3">\n\t<view type="grid" name="#4"/>\n\t<view type="form" name="#5"/>\n</action-view>'],
  ['action-condition','<action-condition name="#1">\n\t<check field="#2" error="#3"/>\n</action-condition>'],
  ['cdata','<![CDATA[\n\t#0\n]]>'],
  ['context','<context name="#1" expr="#2"/>'],
  ['attribute','<attribute name="#1" for="#2" expr="#3"/>']
];

const help = {
  $request: 'Requête du script et contexte du formulaire.',
  $response: 'Réponse du script envoyée au formulaire.',
  $em: 'Gestionnaire JPA. Nécessite transactional="true" dans un script Axelor.',
  $json: 'Dépôt des enregistrements JSON.',
  log: 'Journal, si une variable log est définie dans le contexte.'
};
const methods = {
  $response: [
    ['setValue','"#1", #2','Modifie la valeur d’un champ.'],
    ['setValues','#1','Applique plusieurs valeurs au formulaire.'],
    ['setAttr','"#1", "#2", #3','Modifie un attribut du champ.'],
    ['setError','"#1"','Affiche une erreur.'],
    ['setInfo','"#1"','Affiche une information.'],
    ['setNotify','"#1"','Affiche une notification.'],
    ['setAlert','"#1"','Affiche une alerte.'],
    ['setReload','#1','Demande le rechargement si vrai.'],
    ['setColor','"#1", "#2"','Définit la couleur du champ.'],
    ['setHidden','"#1", #2','Masque le champ si vrai.'],
    ['setReadonly','"#1", #2','Passe le champ en lecture seule si vrai.'],
    ['setRequired','"#1", #2','Rend le champ obligatoire si vrai.']
  ],
  $request: [
    ['getContext','','Renvoie le contexte du formulaire.'],
    ['getUser','','Renvoie l’utilisateur connecté.'],
    ['getModel','','Renvoie le nom du modèle.'],
    ['getData','','Renvoie les données de la requête.'],
    ['getAction','','Renvoie le nom de l’action.']
  ],
  $em: [
    ['find','#1.class, #2','Recherche une entité par classe et identifiant.'],
    ['createQuery','"#1"','Prépare une requête JPQL.'],
    ['createNativeQuery','"#1"','Prépare une requête SQL native.'],
    ['persist','#1','Rend une nouvelle entité persistante.'],
    ['merge','#1','Renvoie une copie gérée de l’entité.'],
    ['remove','#1','Supprime une entité gérée.'],
    ['flush','','Synchronise les modifications avec la base.']
  ]
};

// Les noms de modèles proviennent uniquement du catalogue autorisé par Axelor.
// Seuls les préfixes de noms et les critères de métadonnées sont utilisés pour les suggestions.
let alt = false;

// Le survol simple ne lit aucune donnée de session.
async function userHover(contents,token) {
  const controller = new AbortController();
  const sub = token?.onCancellationRequested?.(()=>controller.abort());
  try {
    const {user} = await api('public/app/info',null,controller.signal);
    if (token?.isCancellationRequested || !alt) return {contents};
    if (!user?.login) throw Error('Aucun utilisateur connecté.');
    const text = [user.name,user.login,user.id].filter(x=>x!=null)
      .join(' · ').replace(/[\x60\r\n]/g,' ').slice(0,200);
    contents.push({value:'Session Axelor  \n\x60'+text+'\x60',isTrusted:false});
  } catch {
    if (alt && !token?.isCancellationRequested) contents.push({value:'Session indisponible.'});
  } finally { sub?.dispose(); }
  return {contents};
}

const USER = 'com.axelor.auth.db.User';
const simple = name => name.split('.').pop();
const catalog = new Map();
const ttl = 120000;
function clearCatalog() { catalog.clear(); }

async function api(path,body,signal) {
  const headers = {Accept:'application/json'};
  if (body) {
    const csrf = document.cookie.match(/(?:^|;\s*)CSRF-TOKEN=([^;]*)/)?.[1] || '';
    headers['X-CSRF-Token'] = decodeURIComponent(csrf);
    headers['Content-Type'] = 'application/json';
  }
  const timeout = new AbortController();
  const abort = ()=>timeout.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort',abort,{once:true});
  const timer = setTimeout(abort,12000);
  try {
    const res = await fetch(new URL('ws/'+path,new URL('.',location.href)),{
      method:body?'POST':'GET',credentials:'same-origin',mode:'same-origin',
      cache:'no-store',headers,body:body?JSON.stringify(body):undefined,signal:timeout.signal
    });
    if (res.status===401 || res.status===403) clearCatalog();
    if (res.status===403) throw Error('Accès refusé par Axelor.');
    if (res.status===401 || !res.headers.get('content-type')?.includes('json'))
      throw Error('Session indisponible. Reconnectez-vous à Axelor.');
    if (!res.ok) throw Error('Erreur Axelor ('+res.status+').');
    const j = await res.json();
    if (path!=='public/app/info' && j.status!==0) throw Error('Axelor a refusé la demande.');
    return j;
  } catch (e) {
    if (e.name==='AbortError') throw Error('Délai dépassé ou demande annulée.');
    if (e instanceof TypeError || e instanceof SyntaxError) throw Error('Réponse Axelor indisponible.');
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',abort);
  }
}

function cached(key,load) {
  const old = catalog.get(key);
  if (old?.until>Date.now()) return old.promise;
  const entry = {until:Date.now()+ttl};
  entry.promise = load().catch(e=>{
    if (catalog.get(key)===entry) catalog.delete(key);
    throw e;
  });
  if (catalog.size>=80) catalog.delete(catalog.keys().next().value);
  catalog.set(key,entry);
  return entry.promise;
}

function models() {
  return cached('models',async()=>{
    const {data} = await api('meta/models');
    if (!Array.isArray(data)) throw Error('Catalogue des modèles indisponible.');
    return [...new Set(data.filter(n=>typeof n==='string' && /^(?:[A-Za-z_]\w*\.)+[A-Za-z_]\w*$/.test(n)))];
  });
}
function resolveModel(names,raw) {
  const name = raw.replace(/\.class$/,'');
  if (names.includes(name)) return name;
  const matches = names.filter(n=>simple(n)===name);
  return matches.length===1 ? matches[0] : null;
}

async function fields(name) {
  const names = await models();
  const model = resolveModel(names,name);
  if (!model) return [];
  return cached(model,async()=>{
    const {data} = await api('meta/fields/'+encodeURIComponent(model));
    if (!Array.isArray(data?.fields)) throw Error('Champs indisponibles pour ce modèle.');
    return data.fields.filter(f=>f && typeof f.name==='string' && /^[a-zA-Z_]\w*$/.test(f.name)
      && !f.password && !f.encrypted && !f.hidden && !f.sensitive &&
      !/password|passwd|secret|token|apikey|privatekey|credential|salt|authentication/i.test(f.name.replaceAll('_','')))
      .map(f=>({name:f.name,type:String(f.type || '').toUpperCase().replace(/[- ]/g,'_'),
        label:String(f.title || f.name),target:typeof f.target==='string'?f.target:null,
        options:Array.isArray(f.selectionList)?f.selectionList.filter(o=>o && o.value!=null)
          .map(o=>({value:o.value,title:String(o.title || o.value)})):[],
        protected:!!(f.readonly || f.readOnly || f.virtual || f.transient || f.name==='id' || f.name==='version'),
        virtual:!!(f.virtual || f.transient),
        primary:!!f.nameColumn,large:!!(f.large || f.json || f.virtual)}));
  });
}

export async function previewFields(name) {
  return (await fields(name)).filter(f=>f.name!=='id' && !f.large && !f.target &&
    /^(STRING|BOOLEAN|INTEGER|LONG|DOUBLE|DECIMAL|DATE|TIME|DATETIME|ENUM)$/.test(f.type));
}

export async function previewRows(name,key,raw='',offset=0,signal) {
  if (!(await models()).includes(name) || (key && !(await previewFields(name)).some(f=>f.name===key))) {
    throw Error('Modèle ou champ inaccessible.');
  }
  const names = key ? ['id',key] : ['id'];
  const data = raw ? {_domain:'self.id = :axpId',_domainContext:{axpId:Number(raw)}} : {};
  const result = await api('rest/'+encodeURIComponent(name)+'/search',{
    fields:names,limit:raw?1:10,offset,sortBy:['id'],data
  },signal);
  if (!Array.isArray(result.data ?? [])) throw Error('Format de résultat inattendu.');
  const rows=(result.data || []).slice(0,10).filter(r=>r && (!raw || String(r.id)===raw));
  const scalar = value => ['number','string','boolean'].includes(typeof value) ? String(value).slice(0,240) : '–';
  return {names,total:result.total,rows:rows.map(r=>names.map(k=>scalar(r[k])))};
}

const variables = {
  __user__:'Utilisateur connecté. Dans un action-script, utilisez $request.getUser().',
  __id__:'Identifiant courant, si le contexte le fournit.',
  __ids__:'Identifiants sélectionnés dans le contexte.',
  __this__:'Enregistrement du formulaire avec les modifications en cours.',
  __self__:'Référence persistante de l’enregistrement courant, si disponible.',
  __parent__:'Contexte du formulaire parent.',
  __ref__:'Première référence du contexte de recherche, si disponible.',
  __date__:'Date locale du serveur (LocalDate).',
  __time__:'Date et heure locales du serveur (LocalDateTime).',
  __datetime__:'Date et heure avec fuseau (ZonedDateTime).',
  __config__:'Configuration accessible dans ce contexte.'
};
const repoHint = 'Dépôt JPA du modèle. Utilisez find(id) pour un enregistrement ou all() pour préparer une requête.';
const previewHint = 'Ouvrez « Aperçu des données » dans la barre pour consulter les valeurs autorisées.';
const USER_PATH = /(?:__user__|\$request\??\.getUser\s*\(\s*\)|\$request\??\.user)((?:\??\.\w+)*)\??\.(\w*)$/;
function preceding(model,p,left) {
  let tail = left.slice(-1200);
  if (!tail.includes('__repo__') && !USER_PATH.test(tail)) {
    for (let i=p.lineNumber-1;i>=Math.max(1,p.lineNumber-8) && tail.length<1200;i--) {
      const prev = model.getLineContent(i).slice(-1200);
      if (!prev.includes('__repo__') && /[;{}]\s*$/.test(prev)) break;
      tail = prev+'\n'+tail;
      if (tail.includes('__repo__')) break;
    }
  }
  return tail.slice(-1200);
}

function repository(tail) {
  const from = tail.lastIndexOf('__repo__');
  if (from<0) return null;
  return tail.slice(from).match(/^__repo__\s*\(\s*([\w.]+)\s*\)([\s\S]*)$/);
}

// Contexte propre au document. Le texte analysé reste dans le navigateur.
const contexts = new WeakMap(), recent = new WeakMap();
function beforeCursor(model,p,left) {
  let entry = recent.get(model);
  if (!entry || entry.line !== p.lineNumber) {
    const lines = [];
    let size = 0;
    for (let i=p.lineNumber-1;i>=Math.max(1,p.lineNumber-250) && size<32768;i--) {
      const part=model.getLineContent(i).slice(-32768);
      lines.push(part);
      size+=part.length+1;
    }
    entry={line:p.lineNumber,text:lines.length?lines.reverse().join('\n')+'\n':''};
    recent.set(model,entry);
  }
  return (entry.text+left).slice(-32768);
}

// Signatures de la plateforme. Les extraits sont insérés dans l’éditeur, jamais exécutés.
// Nom, paramètres, retour, aide, corps facultatif (sinon un arrêt Tab par paramètre).
const repositories = [
  ['find','Long id','T','Recherche par identifiant. Renvoie null si la fiche est absente.'],
  ['findByIds','List<Long> ids','List<T>','Recherche plusieurs fiches par leurs identifiants.'],
  ['all','','Query<T>','Prépare une requête sur ce modèle.'],
  ['create','Map valeurs','T','Construit une fiche à partir des valeurs fournies.'],
  ['copy','T fiche, boolean profond','T','Copie la fiche. Le second argument active la copie profonde.'],
  ['save','T fiche','T','Enregistre la fiche si le script est exécuté.'],
  ['merge','T fiche','T','Fusionne les changements et renvoie la fiche gérée.'],
  ['persist','T fiche','void','Rend une nouvelle fiche persistante.'],
  ['refresh','T fiche','void','Recharge la fiche et écrase ses modifications locales.'],
  ['flush','','void','Synchronise les modifications en attente avec la base.'],
  ['remove','T fiche','void','Supprime cette fiche si le script est exécuté.']
];
const queries = [
  ['filter','String condition, Object... valeurs','Query<T>','Filtre paramétré sur les champs de self.','filter("self.#1 = ?", #2)'],
  ['order','String tri','Query<T>','Trie par champ. Préfixez le nom par - pour inverser le tri.','order("#1")'],
  ['bind','String nom, Object valeur','Query<T>','Affecte un paramètre nommé du filtre.','bind("#1", #2)'],
  ['select','String... champs','Selector','Choisit les colonnes à lire.','select("#1")'],
  ['fetchOne','[int décalage]','T','Renvoie le premier résultat ou null.','fetchOne()'],
  ['fetch','[int limite, int décalage]','List<T>','Lit les résultats avec une limite et un décalage facultatifs.','fetch(#1)'],
  ['fetchStream','[int limite]','Stream<T>','Ouvre un flux de résultats à fermer après utilisation.'],
  ['count','','long','Compte les résultats.'],
  ['update','String champ, Object valeur','int','Modifie les fiches ciblées et renvoie le nombre de fiches affectées.','update("#1", #2)'],
  ['readOnly','','Query<T>','Active la lecture seule pour les résultats.'],
  ['cacheable','','Query<T>','Autorise la mise en cache des résultats.'],
  ['autoFlush','boolean actif','Query<T>','Règle la synchronisation automatique avant lecture.'],
  ['translate','[boolean actif]','Query<T>','Active ou désactive la traduction des résultats.','translate()']
];
const collections = [
  ['size','','int','Compte les éléments.'],
  ['isEmpty','','boolean','Teste si la collection est vide.'],
  ['contains','T élément','boolean','Teste la présence de cet élément.'],
  ['first','','T','Lit le premier élément. La collection doit être non vide.'],
  ['last','','T','Lit le dernier élément. La collection doit être non vide.'],
  ['each','Closure traitement','C','Parcourt les éléments et renvoie la collection initiale.','each { #1 -> #2 }'],
  ['eachWithIndex','Closure traitement','C','Parcourt les éléments avec leur indice.','eachWithIndex { #1, #2 -> #3 }'],
  ['collect','Closure transformation','List<?>','Transforme chaque élément.','collect { #1 -> #2 }'],
  ['find','Closure condition','T','Cherche le premier élément correspondant ou renvoie null.','find { #1 -> #2 }'],
  ['findAll','Closure condition','C','Garde les éléments qui vérifient la condition.','findAll { #1 -> #2 }'],
  ['any','Closure condition','boolean','Teste si au moins un élément convient.','any { #1 -> #2 }'],
  ['every','Closure condition','boolean','Teste si tous les éléments conviennent.','every { #1 -> #2 }']
];
const lists = [...collections,['get','int indice','T','Lit un élément par son indice à partir de zéro.']];
const numeric = [
  ['intValue','','int','Convertit en entier.'],
  ['longValue','','long','Convertit en entier long.'],
  ['doubleValue','','double','Convertit en nombre à virgule flottante.'],
  ['abs','','T','Renvoie la valeur absolue.']
];
const dates = [
  ['getYear','','int','Lit l’année.'],['getMonthValue','','int','Lit le mois de 1 à 12.'],
  ['getDayOfMonth','','int','Lit le jour du mois.'],['getDayOfWeek','','DayOfWeek','Lit le jour de la semaine.'],
  ...['Days','Months','Years'].flatMap((unit,i)=>['plus','minus'].map((op,j)=>
    [op+unit,'long nombre','T',(j?'Retire':'Ajoute')+' un nombre de '+['jours','mois','années'][i]+'.'])),
  ['isBefore','T autre','boolean','Teste si cette date précède l’autre.'],
  ['isAfter','T autre','boolean','Teste si cette date suit l’autre.'],
  ['format','DateTimeFormatter format','String','Formate la date.']
];
const times = [
  ['plusHours','long heures','T','Ajoute des heures.'],['plusMinutes','long minutes','T','Ajoute des minutes.'],
  ['getHour','','int','Lit l’heure.'],['getMinute','','int','Lit les minutes.']
];
const dateTimes = [...dates,...times,['toLocalDate','','LocalDate','Extrait la date.'],['toLocalTime','','LocalTime','Extrait l’heure.']];
const scalars = new Map(Object.entries({
  String:[
    ['trim','','String','Retire les espaces aux extrémités.'],
    ['toUpperCase','','String','Convertit en majuscules.'],['toLowerCase','','String','Convertit en minuscules.'],
    ['length','','int','Compte les unités de texte UTF-16.'],['isEmpty','','boolean','Teste si le texte est vide.'],
    ['isBlank','','boolean','Teste si le texte est vide ou ne contient que des espaces.'],
    ['contains','CharSequence texte','boolean','Recherche un fragment.'],
    ['startsWith','String préfixe','boolean','Teste le début du texte.'],
    ['endsWith','String suffixe','boolean','Teste la fin du texte.'],
    ['substring','int début, int fin','String','Extrait le texte entre ces indices, fin exclue.'],
    ['replace','String ancien, String nouveau','String','Remplace les occurrences du texte.'],
    ['equalsIgnoreCase','String autre','boolean','Compare sans tenir compte de la casse.']
  ],
  BigDecimal:[...numeric,
    ['add','BigDecimal valeur','BigDecimal','Additionne deux nombres.'],
    ['subtract','BigDecimal valeur','BigDecimal','Soustrait la valeur.'],
    ['multiply','BigDecimal facteur','BigDecimal','Multiplie par le facteur.'],
    ['divide','BigDecimal diviseur, int échelle, RoundingMode arrondi','BigDecimal','Divise avec une précision et un arrondi explicites.'],
    ['setScale','int échelle, RoundingMode arrondi','BigDecimal','Règle le nombre de décimales.'],
    ['compareTo','BigDecimal autre','int','Renvoie un entier négatif, nul ou positif selon la comparaison.'],
    ['toPlainString','','String','Écrit le nombre sans exposant.']
  ],
  Integer:numeric,Long:numeric,Double:numeric,Float:numeric,BigInteger:numeric,
  Boolean:[['booleanValue','','boolean','Lit le booléen.']],
  LocalDate:dates,LocalTime:times,LocalDateTime:dateTimes,ZonedDateTime:dateTimes
}));
const common = [['toString','','String','Renvoie une représentation textuelle.'],
  ['equals','Object autre','boolean','Teste l’égalité avec un autre objet.']];
const fieldTypes = {STRING:'String',TEXT:'String',LONG:'Long',INTEGER:'Integer',DOUBLE:'Double',
  DECIMAL:'BigDecimal',BOOLEAN:'Boolean',DATE:'LocalDate',TIME:'LocalTime',DATETIME:'LocalDateTime'};
const boxed = {int:'Integer',long:'Long',double:'Double',boolean:'Boolean',float:'Float'};
const upperFirst = s=>s[0].toUpperCase()+s.slice(1);
const isMany = f=>/_TO_MANY$/.test(f.type);
function fieldType(f) {
  if (!f.target) return fieldTypes[f.type] || f.type || 'Object';
  const name=simple(f.target);
  return isMany(f)?(f.type==='MANY_TO_MANY'?'Set':'List')+'<'+name+'>':name;
}

// Analyse lexicale légère. Conserver la portée des variables, des appels et des boucles.
function analyse(source,chosen) {
  let env=new Map(), current=chosen;
  const blocks=[], calls=[];
  let line=[], quote=null, comment=false;
  const type=(kind,name)=>name?{kind,name,path:[]}:null;
  const classOf=args=>{
    const name=args.filter(x=>typeof x==='string').join('').replace(/\.class$/,'');
    return /^(?:[a-zA-Z_]\w*\.)*[A-Z]\w*$/.test(name)?name:'';
  };
  function element(t) {
    if (t?.kind==='list' || t?.kind==='set' || t?.path?.length) return {...t,path:[...t.path,{index:true}]};
    return null;
  }
  function infer(parts) {
    let i=0;
    for (let n=0;n<parts.length;n++) {
      if (['=',',','return','->','in',';',':'].includes(parts[n])) i=n+1;
    }
    const root=parts[i++],args=parts[i]?.args;
    let t=env.get(root);
    if (root?.literal!=null) t=type('record','String');
    else if (root==='new' && /^[A-Z]\w*$/.test(parts[i]) && parts[i+1]?.args) {
      t=type('record',parts[i]); i+=2;
    } else if (root==='__repo__' && args) {t=type('repo',classOf(args));i++;}
    else if (root==='__user__') t=type('record',USER);
    else if (['__this__','__self__','self'].includes(root)) t=type('record',current);
    else if (root==='$request') t=type('request',USER);
    else if (root==='$em') t=type('em',USER);
    else if (root==='Query'||root==='JPA') t=type('factory',USER);
    else if (root==='context') t=type('context',current||'?');
    while (t && i<parts.length) {
      if (t.path.length>=48) return null;
      const dot=parts[i++];
      if (dot?.index) {t=element(t);continue;}
      if (dot!=='.') return null;
      const key=parts[i++],call=parts[i]?.args;
      if (call) i++;
      if (t.kind==='request') {
        if (['getUser','user'].includes(key)) t=type('record',USER);
        else if (['getContext','context'].includes(key)) t=type('context',current||'?');
        else return null;
      } else if (t.kind==='context' && key==='asType' && call) {
        t=type('record',classOf(call));
      } else if (t.kind==='factory' && ['of','all'].includes(key) && call) {
        t=type('query',classOf(call));
      } else if (t.kind==='em' && key==='find' && call) {
        t=type('record',classOf(call.slice(0,call.indexOf(','))));
      } else if (t.kind==='repo' && call) {
        const returns=repositories.find(row=>row[0]===key)?.[2];
        if (!returns || returns==='void') return null;
        t={...t,kind:returns==='Query<T>'?'query':returns==='List<T>'?'list':'record'};
      } else if (t.kind==='query' && call) {
        if (key==='filter') t={...t,filter:call[0]?.literal||''};
        else if (key==='bind') t={...t,bound:[...(t.bound||[]),call[0]?.literal]};
        else if (key==='fetchOne') t={...t,kind:'record'};
        else if (key==='fetch') t={...t,kind:'list'};
        else if (key==='select') t={...t,kind:'selector'};
        else if (key==='count' || key==='update') t=type('record',key==='count'?'Long':'Integer');
        else if (!['order','readOnly','cacheable','translate','autoFlush'].includes(key)) return null;
      } else if (['record','context','list','set'].includes(t.kind) && typeof key==='string') {
        // Les types des relations sont résolus à la demande, après analyse de la ligne.
        t={...t,path:[...t.path,call?{method:key,empty:!call.length}:key]};
      } else return null;
    }
    return t;
  }
  function assign() {
    const eq=line.indexOf('=');
    const n=eq<0?line.length:eq;
    const variable=line[n-1];
    let declared=null;
    if (typeof variable==='string' && /^[a-zA-Z_$][\w$]*$/.test(variable)) {
      if (n===2 && typeof line[0]==='string' && (/^[A-Z]\w*$/.test(line[0]) || Object.hasOwn(boxed,line[0])))
        declared=type('record',boxed[line[0]]||line[0]);
      else if (n===5 && ['List','Set'].includes(line[0]) && line[1]==='<' && line[3]==='>' && typeof line[2]==='string')
        declared=type(line[0].toLowerCase(),line[2]);
    }
    if (eq<0 && declared) env.set(variable,declared);
    else if (eq>0 && typeof variable==='string') {
      const rhs=line.slice(eq+1);
      const t=declared && scalars.has(declared.name) && declared.kind==='record'?declared:infer(rhs)||declared;
      if (t && !chosen && rhs[0]==='$request' && rhs.includes('asType') &&
          t.kind==='record' && !t.path.length) current=t.name;
      env.set(variable,t);
    } else if (env.get(line[0])?.kind==='query') {
      const t=infer(line);
      if (t?.kind==='query') env.set(line[0],t);
    }
    line=[];
  }
  function enter() {
    let item, key='it';
    const loop=line.at(-1)?.args;
    if (line[0]==='for' && loop && loop.includes('in')) {
      const n=loop.indexOf('in');
      key=loop[n-1]; item=element(infer(loop.slice(n+1)));
    } else if (['each','eachWithIndex','collect','findAll','find','any','every'].includes(line.at(-1))) {
      item=element(infer(line.slice(0,-2)));
    }
    blocks.push({env,current,item,head:line});
    env=new Map(env);
    if (item) env.set(key,item);
    line=[];
  }
  for (let i=0;i<source.length;) {
    const c=source[i],pair=source.slice(i,i+2);
    if (pair==='//' || pair==='/*') {
      const end=source.indexOf(pair==='//'?'\n':'*/',i+2);
      if (end<0) {comment=true;break;}
      i=pair==='//'?end:end+2;
      continue;
    }
    if (c==="'" || c==='"') {
      const delim=source.startsWith(c.repeat(3),i)?c.repeat(3):c;
      i+=delim.length;
      const from=i;
      while (i<source.length && !source.startsWith(delim,i)) i+=source[i]==='\\'?2:1;
      const literal=source.slice(from,i);
      if (i>=source.length) {quote=literal;break;}
      line.push({literal});i+=delim.length;continue;
    }
    if (c==='(' || c==='[') {calls.push({head:line,bracket:c});line=[];i++;continue;}
    if (c===')' || c===']') {
      const group=calls.pop();
      if (group) {
        const args=line;line=group.head;
        line.push(group.bracket==='('?{args}:{index:args});
      }
      i++;continue;
    }
    if (c==='{') {enter();i++;continue;}
    if (c==='}') {
      const scope=blocks.pop();
      if (scope) {env=scope.env;current=scope.current;}
      line=scope?.item && scope.head[0]!=='for'?[...scope.head,{args:['closure']}]:[];
      i++;continue;
    }
    if (pair==='->') {
      const scope=blocks.at(-1);
      if (scope) {
        env=new Map(scope.env);
        const key=line[line.includes(',')?line.indexOf(',')-1:line.length-1];
        if (key) env.set(key,scope.item);
      }
      line=[];i+=2;continue;
    }
    if (c===';' || c==='\n') {
      if (!calls.length && line.length && (c===';' ||
          (!['.','='].includes(line.at(-1)) && !/^\s*\??\./.test(source.slice(i+1,i+130))))) assign();
      i++;continue;
    }
    if (/\s/.test(c)) {i++;continue;}
    if (pair==='?.'||pair==='*.') {line.push('.');i+=2;continue;}
    if (/[\w$]/.test(c)) {
      const start=i++;
      while (i<source.length && /[\w$]/.test(source[i])) i++;
      line.push(source.slice(start,i));
    } else {line.push(c);i++;}
  }
  const head=calls.at(-1)?.head||[];
  const dot=line.at(-1)==='.'?line.length-1:line.length-2;
  return {quote,comment,current,env,method:head.at(-1),owner:head.at(-3),
    arg:line.filter(v=>v===',').length,first:line[0]?.literal,
    receiver:head.at(-2)==='.'?infer(head.slice(0,-2)):null,
    target:line[dot]==='.'?infer(line.slice(0,dot)):null};
}

// Le contexte XML tient compte des attributs placés après le curseur.
function xmlScope(source,model,p) {
  const stack=[];
  const tags=/<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<(\/?)([\w:.-]+)((?:[^<>"']|"[^"]*"|'[^']*')*)(?:"([^"]*)$|'([^']*)$|(>)|$)/g;
  for (const match of source.matchAll(tags)) {
    if (!match[2]) continue;
    const name=match[2].split(':').pop().toLowerCase();
    if (match[1]) {
      const i=stack.map(t=>t.name).lastIndexOf(name);
      if (i>=0) stack.length=i;
      continue;
    }
    const attrs=Object.create(null);
    let text=match[3];
    if (!match[6] && (match[4]!=null || match[5]!=null)) {
      const quote=match[4]!=null?'"':"'";
      let rest=model.getLineContent(p.lineNumber).slice(p.column-1);
      for (let n=p.lineNumber+1; n<=Math.min(model.getLineCount(),p.lineNumber+12) && !/[<>]/.test(rest);n++)
        rest+='\n'+model.getLineContent(n);
      const end=rest.indexOf(quote);
      if (end>=0 && !rest.slice(0,end).includes('<'))
        text+='"" '+rest.slice(end+1).split(/[<>]/,1)[0];
    }
    for (const a of text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]]=a[2]??a[3];
    if (!match[6]) {
      const attr=match[3].match(/([\w:.-]+)\s*=\s*$/)?.[1];
      return {stack,name,attrs,attr,value:match[4]??match[5]??''};
    }
    if (!/\/\s*$/.test(match[3])) stack.push({name,attrs});
  }
  return {stack,name:stack.at(-1)?.name,attrs:stack.at(-1)?.attrs||{}};
}

const ATTRS={
  hidden:'Masquer le champ',readonly:'Lecture seule',required:'Champ obligatoire',
  title:'Libellé',domain:'Filtre de relation',color:'Couleur',
  'value:set':'Définir la valeur','value:add':'Ajouter un élément','value:del':'Retirer un élément'
};
const pathEnd=/^((?:[a-zA-Z_]\w*(?:\[\])?\.)*)(\w*)$/;
function filterPath(text) {
  const clean=text.replace(/'(?:''|[^'])*(?:'|$)/g,'#');
  return clean.match(/(?<![\w$.])self\.((?:[a-zA-Z_]\w*(?:\[\])?\.)*)(\w*)$/);
}
function parameters(t) {
  const clean=(t.filter||'').replace(/'(?:''|[^'])*(?:'|$)/g,' ');
  return [...new Set([...clean.matchAll(/(?<!:):([A-Za-z_]\w*)/g)].map(m=>m[1]))]
    .filter(k=>!t.bound?.includes(k));
}
async function pathFields(type,trail,token,query=false) {
  if (!type?.name || type.name==='?') return [];
  let list=await fields(type.name);
  const path=[...(type.path||[]),...trail.split('.').filter(Boolean)];
  for (const step of path) {
    if (token?.isCancellationRequested) return [];
    const field=list.find(f=>f.name===step.replace(/\[\]$/,''));
    if (!field?.target) return [];
    if (/_TO_MANY$/.test(field.type) && !query) return [];
    list=await fields(field.target);
  }
  return list;
}
function details(f) {
  return [f.label,f.type,f.target,f.options?.length?
    f.options.slice(0,6).map(o=>o.value+' = '+o.title).join(', ')+(f.options.length>6?'…':''):'']
    .filter(Boolean).join(' · ');
}
async function metaNames(views,prefix,owner,viewType,stale) {
  if (!/^[\w.-]{0,150}$/.test(prefix)) return [];
  const ref=views?'MetaView':'MetaAction';
  const model=views && owner?resolveModel(await models(),owner):null;
  const type=views && /^[a-z-]+$/.test(viewType||'')?viewType:null;
  const q=prefix.toLowerCase();
  const key=JSON.stringify([ref,model,type,q]);
  if (!catalog.has(key)) await new Promise(resolve=>setTimeout(resolve,150));
  if (stale()) return [];
  return cached(key,async()=>{
    const tests=[],args={};
    if (q) { tests.push('LOWER(self.name) LIKE :prefix');args.prefix=q+'%'; }
    if (views) {
      tests.push('COALESCE(self.extension, FALSE) = FALSE','COALESCE(self.computed, FALSE) = FALSE');
      if (model) {tests.push('self.model = :modelName');args.modelName=model;}
      if (type) {tests.push('self.type = :viewType');args.viewType=type;}
    }
    const {data}=await api('rest/com.axelor.meta.db.'+ref+'/search',{
      fields:['name','type','module','model'],sortBy:['name'],limit:80,offset:0,
      data:tests.length?{_domain:tests.join(' AND '),_domainContext:args}:{}
    });
    const names=new Map();
    for (const r of data||[]) {
      if (typeof r.name!=='string' || !/^[\w.-]+$/.test(r.name) ||
          !r.name.toLowerCase().startsWith(q)) continue;
      if (!names.has(r.name)) names.set(r.name,[r.type,r.module,r.model].filter(Boolean).join(' · '));
    }
    return [...names];
  });
}

function cursorRepo(ed) {
  const model = ed.getModel(), p = ed.getPosition?.();
  if (!p || !model) return '';
  const line = model.getLineContent(p.lineNumber);
  if (/__user__|\$request\??\.(?:getUser|user)/.test(line) && !line.includes('__repo__')) return '';
  const match = repository(preceding(model,p,line));
  return match && !/\n\s*[^.\s?]/.test(match[2]) ? match[1] : '';
}

function createProvider(L, bridge=false, domainPath) {
  const K = L.CompletionItemKind;
  function snippet(label,body,detail,kind=K.Snippet) {
    return {label, kind, detail,
      insertText:body.replace(/\$(?=[a-zA-Z_])/g,'\\$').replace(/#(\d+)/g,(_,n)=>'$'+n),
      insertTextRules:L.CompletionItemInsertTextRule.InsertAsSnippet};
  }
  const xml = xmlSnippets.map(([k,v])=>snippet(k,v,'Extrait XML Axelor'));
  const groovy = [
    ...GROOVY_SNIPPETS.map(([k,v])=>snippet(k,v,v.startsWith('$em') ? help.$em : 'Extrait Groovy')),
    ...Object.entries(help).map(([label,detail])=>({label,detail,kind:K.Variable,insertText:label})),
    ...[...GROOVY_KEYWORDS,...GROOVY_LITERALS,...GROOVY_TYPES].map(label=>({label,kind:K.Keyword,insertText:label}))
  ];
  const member = {};
  for (const [k,rows] of Object.entries(methods)) {
    member[k] = rows.map(([name,args,desc]) =>
      snippet(name,name+'('+args+')',desc+(k==='$em'?' '+help.$em:''),K.Method));
  }

  const fieldItem=f=>({label:f.name,kind:K.Field,insertText:f.name,detail:details(f)});
  const triggers=new Set(['order','filter','select','bind','update','setAttr','setValue','setHidden','setRequired','setReadonly','setColor']);
  const suggest={id:'editor.action.triggerSuggest',title:'Proposer des champs'};
  for (const item of member.$response) if (triggers.has(item.label)) item.command=suggest;
  function methodItem([name,params,returns,help,body],type,container='') {
    const expand=s=>s.replace(/\bT\b/g,type).replace(/\bC\b/g,container);
    const args=params?params.split(',').map((_,i)=>'#'+(i+1)).join(', '):'';
    const detail=name+'('+expand(params)+') → '+expand(returns);
    const item=snippet(name,body || name+'('+args+')',detail,K.Method);
    item.documentation=help;
    if (triggers.has(name)) item.command=suggest;
    return item;
  }

  // Chaque étape utilise le type de retour de la précédente. Les chaînes de requête
  // et les attributs XML passent séparément par pathFields, sans méthodes.
  async function membersFor(target,stale) {
    let {kind,name}=target;
    if (!name || name==='?' || target.path.length>48) return [];
    if (kind==='repo' || kind==='query' || kind==='selector') {
      const rows=kind==='repo'?repositories:kind==='selector'?
        [['fetch','int limite, int décalage','List<Map>','Lit les colonnes sélectionnées avec une limite et un décalage.']]:queries;
      return rows.filter(r=>r[0]!=='filter' || target.filter==null).map(r=>methodItem(r,simple(name)));
    }
    for (let i=0;i<=target.path.length;i++) {
      if (stale()) return [];
      const step=target.path[i], many=kind==='list'||kind==='set';
      const element=simple(name), container=(kind==='set'?'Set':'List')+'<'+element+'>';
      const rows=many?(kind==='list'?lists:collections):scalars.get(name);
      if (step?.index) {
        if (!many) return [];
        kind='record';continue;
      }
      if (step?.method) {
        const method=rows?.find(r=>r[0]===step.method) || common.find(r=>r[0]===step.method);
        if (method) {
          const result=method[2];
          if (result==='C') continue;
          if (result==='T') {kind='record';continue;}
          if (result==='List<?>') {kind='list';name='?';continue;}
          name=boxed[result] || result;
          if (!scalars.has(name)) return [];
          kind='record';continue;
        }
      }
      if (rows) {
        if (step) return [];
        return [...rows,...common].map(row=>methodItem(row,element,container));
      }
      if (name==='?' || stale()) return [];
      const list=await fields(name);
      if (!list.length || stale()) return [];
      if (step) {
        const f=step.method?list.find(f=>step.empty && !f.virtual && step.method==='get'+upperFirst(f.name)):
          list.find(f=>f.name===step);
        if (!f) return [];
        name=f.target || fieldTypes[f.type];
        if (!name) return [];
        kind=isMany(f)?(f.type==='MANY_TO_MANY'?'set':'list'):'record';
        continue;
      }
      const items=list.map(fieldItem);
      if (kind==='context') return items;
      for (const f of list) {
        if (f.virtual) continue;
        const suffix=upperFirst(f.name), value=fieldType(f);
        items.push(methodItem(['get'+suffix,'',value,'Lit le champ « '+f.label+' » de '+element+'.'],element));
        if (!f.protected) items.push(methodItem(['set'+suffix,value+' '+f.name,'void',
          'Affecte le champ « '+f.label+' » de '+element+' en mémoire.'],element));
      }
      return items.concat(common.map(row=>methodItem(row,element)));
    }
    return [];
  }
  const repoItem = {...snippet('__repo__','__repo__(#1)#0',repoHint,K.Function),
    command:{id:'editor.action.triggerSuggest',title:'Choisir le modèle'}};
  function special(script) {
    const items = script ? [
      {label:'__user__ → $request.getUser()',filterText:'__user__',insertText:'$request.getUser()',
        kind:K.Variable,detail:variables.__user__}
    ] : Object.entries(variables).map(([label,detail])=>({label,kind:K.Variable,insertText:label,detail}));
    return [repoItem,...items];
  }

  const attrItems = Object.entries(ATTRS).map(([label,detail])=>({
    label,detail,insertText:label,kind:K.Property
  }));
  const responseFields = new Set(['setValue','setAttr','setHidden','setRequired','setReadonly','setColor']);
  const empty = {suggestions:[]};
  const provider = {
    triggerCharacters:['.','$','<','(','_', '"',"'",'-',',',':'],
    provideCompletionItems(model,p,ctx,token) {
      const xmlState=context(model,p), line=model.getLineContent(p.lineNumber);
      const mode=xmlState==='domainBody'?'root':xmlState;
      const left=line.slice(0,p.column-1), word=left.match(/\$?\w*$/)[0];
      const version=model.getVersionId?.();
      const stale=()=>token?.isCancellationRequested || model.isDisposed?.() || version!==model.getVersionId?.();
      function result(items,prefix='',extra=0,incomplete=false) {
        if (stale() || prefix.length>=p.column) return empty;
        const range={startLineNumber:p.lineNumber,endLineNumber:p.lineNumber,
          startColumn:p.column-prefix.length,endColumn:p.column+extra};
        return {incomplete,suggestions:items.map(item=>({...item,range}))};
      }
      const safe=fn=>fn().catch(()=>empty);
      const modelNames=prefix=>safe(async()=>{
        const qualified=prefix.includes('.');
        return result((await models()).map(n=>({label:qualified?n:simple(n),
          filterText:qualified?n:simple(n),insertText:n,kind:K.Class,detail:n})),prefix);
      });
      const paths=(type,match,kind='field')=>safe(async()=>{
        if (!match || !type || (kind==='update' && match[1])) return empty;
        const list=await pathFields(type,match[1],token,['filter','order','select'].includes(kind));
        const usable=list.filter(f=>{
          if (kind==='update') return !f.protected && !/_TO_MANY$/.test(f.type);
          if (kind==='order' || kind==='select') return f.type!=='BINARY' && !f.virtual;
          return true;
        });
        return result(usable.map(fieldItem),match[2]);
      });
      const path=(type,text,kind)=>paths(type,text.match(pathEnd),kind);
      const picked=contexts.get(model);
      if (mode==='jpql' && domainPath) {
        const source=beforeCursor(model,p,left);
        const scope=xmlScope(source,model,p);
        const parent=[...scope.stack].reverse().find(t=>t.attrs.model);
        const ref=domainPath(source,parent?.attrs.model || picked);
        return ref ? path(ref.type,ref.trail+ref.prefix,'filter') : empty;
      }
      const script=mode==='groovy' && model.getLanguageId()!==GROOVY_LANG;
      const markup=mode==='sq' || mode==='dq';
      let source, owner=picked, expression=false;
      if (markup || (mode==='root' && /(?:self\.|<domain>)/.test(left))) {
        source=beforeCursor(model,p,left);
        const x=xmlScope(source,model,p);
        const a=x.attr, v=x.value||'';
        const parent=[...x.stack].reverse().find(t=>t.attrs.model);
        owner=x.attrs.model || parent?.attrs.model || picked;
        const type={name:owner};
        if (a==='model' && /^[\w.]*$/.test(v)) return modelNames(v);
        if ((a==='name' && x.name==='field') || (a==='for' && x.name==='attribute')) {
          return path(type,v.split(',').pop().trimStart());
        }
        if (a==='name' && x.name==='attribute') return result(attrItems,v);
        if (a==='domain' || (x.name==='domain' && !a)) {
          const domain=a?v:source.slice(source.lastIndexOf('>')+1);
          const match=filterPath(domain);
          if (!match) return empty;
          if (a && x.name==='field' && x.attrs.name) type.path=x.attrs.name.split('.');
          return paths(type,match,'filter');
        }
        const view=a==='name' && x.name==='view';
        if (view || (a==='name' && x.name==='action') ||
            /^on(?:Click|Change|Load|New|Save|Select|TabSelect|Search|Open|Refresh|Focus|Blur)$/.test(a||'')) {
          const prefix=v.split(',').pop().trimStart();
          return safe(async()=>{
            const entries=await metaNames(view,prefix,owner,x.attrs.type,stale);
            return result(entries.map(([label,detail])=>({label,detail,kind:K.Reference,insertText:label})),prefix,0,true);
          });
        }
        if (markup) {
          if (!/^\s*eval:\s*/.test(v)) return empty;
          expression=true;
          source=v.replace(/^\s*eval:\s*/,'');
        }
      }
      if (mode!=='groovy' && !expression) {
        const match=left.match(/<?[\w-]*$/)[0];
        if (mode!=='root' && mode!=='body' && !(mode==='tag' && match.startsWith('<'))) return empty;
        if (!match && ctx?.triggerCharacter) return empty;
        return result(xml,match,match.startsWith('<') && line[p.column-1]==='>' ? 1:0);
      }

      const obj=left.match(/(\$(?:request|response|em))\??\.(\w*)$/);
      if (obj) return result(member[obj[1]],obj[2]);
      if (word.startsWith('__')) {
        const items=special(script);
        if (line[p.column-1]==='(') items[0]={...repoItem,insertText:'__repo__',command:undefined};
        return result(items,word);
      }
      source ??= beforeCursor(model,p,left);
      const start=source.lastIndexOf('<![CDATA[');
      if (start>source.lastIndexOf(']]>')) source=source.slice(start+9);
      const state=analyse(source,owner);
      if (state.comment) return empty;
      const {method,receiver:t,arg,quote,target,current}=state;
      if (quote!==null) {
        if (state.owner==='$response' && responseFields.has(method)) {
          if (arg===0) return path({name:current},quote);
          if (method==='setAttr' && arg===1) return result(attrItems,quote);
          if (method==='setValue' && arg===1 && current && state.first) return safe(async()=>{
            const f=(await fields(current)).find(f=>f.name===state.first);
            return result((f?.options||[]).map(o=>({label:String(o.value),insertText:String(o.value),
              detail:o.title,kind:K.EnumMember})),quote);
          });
        }
        if (t?.kind!=='query') return empty;
        if (method==='filter' && arg===0) return paths(t,filterPath(quote),'filter');
        if (method==='order' && arg===0) {
          const value=quote.replace(/^-/,'');
          if (value.startsWith('self.')) return empty;
          return path(t,value,'order');
        }
        if (method==='select') return path(t,quote,'select');
        if (method==='update' && arg===0) return path(t,quote.replace(/^self\./,''),'update');
        if (method==='bind' && arg===0) return result(parameters(t).map(label=>({
          label,insertText:label,kind:K.Variable,detail:'Paramètre du filtre'})),quote);
        return empty;
      }
      const inside=source.match(/__repo__\s*\(\s*([\w.]*)$/);
      if (inside) return modelNames(inside[1]);
      if (/\.\w*$/.test(left)) {
        if (!target) return empty;
        return safe(async()=>{
          const items=await membersFor(target,stale);
          if (/^\s*[({]/.test(line.slice(p.column-1))) {
            for (const item of items) if (item.kind===K.Method) {
              item.insertText=item.label;
              delete item.command;
            }
          }
          return result(items,word);
        });
      }
      if (ctx?.triggerCharacter && !['_','$'].includes(ctx.triggerCharacter)) return empty;
      const vars=[...state.env].filter(([,t])=>t).map(([label,t])=>({
        label,insertText:label,kind:K.Variable,detail:t.name
      }));
      const basic=[...vars,...special(script),...groovy];
      if (expression && current) return safe(async()=>{
        const names=await pathFields({name:current},'',token);
        return result([...names.map(f=>({label:f.name,insertText:f.name,kind:K.Field,detail:details(f)})),...basic],word);
      });
      return result(basic,word);
    },
    provideHover(model,p,token) {
      const line = model.getLineContent(p.lineNumber);
      const mode = context(model,p);
      if (mode!=='groovy' && !(['sq','dq'].includes(mode) && line.includes('eval:'))) return;
      for (const a of line.matchAll(/(__\w+__|\$(?:response|request|em|json)|\blog\b)(?:\??\.(\w+))?/g)) {
        if (p.column<=a.index || p.column>a.index+a[0].length+1) continue;
        const name=a[1], item=member[name]?.find(i=>i.label===a[2]);
        const desc = name==='__repo__'?repoHint : variables[name] || item?.detail || help[name];
        if (!desc) continue;
        const note = name==='__repo__' || name==='__user__' || a[2]==='getUser' ? previewHint :
          variables[name] && mode==='groovy' && model.getLanguageId()!==GROOVY_LANG ?
            'Variable de contexte non garantie dans un action-script.' : '';
        const live = name==='__user__' || (name==='$request' && ['user','getUser'].includes(a[2]));
        const hint = bridge ? (note===previewHint?'Utilisez la commande Axelor Bridge : Aperçu des données.':note) : live?'Maintenez Alt avant le survol pour voir votre session.':note;
        const contents = [{value:'\x60'+a[0]+'\x60\n\n'+desc+(hint?'\n\n'+hint:'')}];
        if (live && alt) return userHover(contents,token);
        return {contents};
      }
    }
  };
  return provider;
}

function providers(m,domainPath) {
  const L=m.languages, provider=createProvider(L,false,domainPath);
  for (const id of [GROOVY_LANG,ACTION_XML_LANG,'xml']) {
    L.registerCompletionItemProvider(id,provider);
    L.registerHoverProvider(id,provider);
  }
}


function setAlt(value) { alt=value; }
export {GROOVY_LANG, ACTION_XML_LANG, GROOVY_KEYWORDS, GROOVY_LITERALS, GROOVY_TYPES, tokenizer, watch, providers, GROOVY_SNIPPETS, xmlSnippets, help, cursorRepo, contexts, fields, models, api, clearCatalog, resolveModel, simple, setAlt, createProvider};
