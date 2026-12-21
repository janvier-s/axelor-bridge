import {GROOVY_LANG, ACTION_XML_LANG, GROOVY_KEYWORDS, GROOVY_LITERALS, GROOVY_TYPES, tokenizer, watch, providers, GROOVY_SNIPPETS, xmlSnippets, help, cursorRepo, contexts, fields, models, api, clearCatalog, resolveModel, simple, setAlt} from './engine.js';

// ---------------------------------------------------------------------------
// Réglages communs aux champs Monaco d’Axelor.
// ---------------------------------------------------------------------------
const ENHANCED_OPTIONS = {
  lineNumbers: 'on',
  folding: true,
  renderLineHighlight: 'line',
  renderWhitespace: 'trailing',
  quickSuggestions: { other: true, comments: false, strings: false },
  parameterHints: { enabled: true },
  inlineSuggest: { enabled: true },
  suggestOnTriggerCharacters: true,
  acceptSuggestionOnEnter: 'smart',
  acceptSuggestionOnCommitCharacter: false,
  snippetSuggestions: 'top',
  wordBasedSuggestions: 'currentDocument',
  hover: { enabled: true },
  contextmenu: true,
  scrollBeyondLastLine: false,
  minimap: { enabled: false },
  stickyScroll: { enabled: false },
  bracketPairColorization: { enabled: true },
  guides: { bracketPairs: true, indentation: true, highlightActiveIndentation: true },
  fixedOverflowWidgets: true,
};

const groovyGrammar = {
  defaultToken: '',
  tokenPostfix: '.groovy',
  ignoreCase: false,

  keywords: GROOVY_KEYWORDS,
  typeKeywords: GROOVY_TYPES,
  literals: GROOVY_LITERALS,

  operators: [
    '~', '!', '@', '%', '^', '*', '-', '+', '=', '<', '>', '|', '&', '$',
    '/', '?', ':', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '>>=',
    '>>>=', '<<=', '==', '!=', '===', '!==', '<=', '>=', '&&', '||', '++',
    '--', '<<', '>>', '>>>', '<=>', '=~', '==~', '**', '**=', '->', '.&',
    '.@', '*.', '..', '..<', '<..', '?:', '?.', '*', '?',
  ],

  brackets: [
    { open: '{', close: '}', token: 'delimiter.curly' },
    { open: '[', close: ']', token: 'delimiter.square' },
    { open: '(', close: ')', token: 'delimiter.parenthesis' },
  ],

  tokenizer: {
    root: [
      // shebang
      { regex: /^#!.*$/, action: { token: 'comment' } },

      // annotations
      { regex: /@[a-zA-Z_]\w*/, action: { token: 'annotation' } },

      // comments
      { regex: /\/\/.*$/, action: { token: 'comment' } },
      { regex: /\/\*/, action: { token: 'comment', next: '@blockComment' } },

      // strings
      { regex: /'''/, action: { token: 'string', next: '@tripleSingle' } },
      { regex: /"""/, action: { token: 'string', next: '@tripleDouble' } },
      { regex: /'/, action: { token: 'string', next: '@single' } },
      { regex: /"/, action: { token: 'string', next: '@double' } },
      { regex: /~\//, action: { token: 'regexp', next: '@regexp' } },

      // numbers
      { regex: /\b0[xX][0-9a-fA-F](?:[0-9a-fA-F_]*[0-9a-fA-F])?[lLgG]?\b/, action: { token: 'number.hex' } },
      { regex: /\b0[bB][01](?:[01_]*[01])?[lLgG]?\b/, action: { token: 'number.binary' } },
      { regex: /\b\d(?:[\d_]*\d)?(?:\.\d(?:[\d_]*\d)?)?(?:[eE][+-]?\d+)?(?:[fFdDgGlLiI])?\b/, action: { token: 'number' } },

      // Axelor script variables ($em, $request, $response, ...)
      { regex: /\$[a-zA-Z_]\w*/, action: { token: 'variable' } },

      // properties / labels / named args (`case x:` / `default:` stay keywords)
      {
        regex: /\b[a-zA-Z_]\w*(?=\s*:)/,
        action: { cases: { '@keywords': 'keyword', '@default': 'type.identifier' } },
      },

      // class names (keywords are all lowercase, so this must come first)
      { regex: /[A-Z]\w*/, action: { token: 'type.identifier' } },

      // identifiers, keywords, types
      {
        regex: /[a-zA-Z_]\w*/,
        action: {
          cases: {
            '@keywords': 'keyword',
            '@typeKeywords': 'keyword',
            '@literals': 'constant.language',
            '@default': 'identifier',
          },
        },
      },

      // whitespace
      { regex: /\s+/, action: { token: 'white' } },

      // delimiters
      { regex: /[{}()\[\]]/, action: { token: '@brackets' } },

      // operators (match whole runs so multi-char operators like ?. ?: <=> resolve)
      {
        regex: /[~!@%^&*\-+=<>|/?.:]+/,
        action: { cases: { '@operators': 'operator', '@default': '' } },
      },
      { regex: /[,;]/, action: { token: '' } },
    ],

    blockComment: [
      { regex: /.*?\*\//, action: { token: 'comment', next: '@pop' } },
      { regex: /.*/, action: { token: 'comment' } },
    ],

    single: [
      { regex: /[^\\']+/, action: { token: 'string' } },
      { regex: /\\[^\n]/, action: { token: 'string.escape' } },
      { regex: /'/, action: { token: 'string', next: '@pop' } },
      { regex: /./, action: { token: 'string' } },
    ],

    double: [
      { regex: /\$\{[^}]*\}/, action: { token: 'variable' } },
      { regex: /\$[a-zA-Z_]\w*/, action: { token: 'variable' } },
      { regex: /[^\\"$]+/, action: { token: 'string' } },
      { regex: /\\[^\n]/, action: { token: 'string.escape' } },
      { regex: /"/, action: { token: 'string', next: '@pop' } },
      { regex: /./, action: { token: 'string' } },
    ],

    tripleSingle: [
      { regex: /[^\\']+/, action: { token: 'string' } },
      { regex: /\\[^\n]/, action: { token: 'string.escape' } },
      { regex: /'''/, action: { token: 'string', next: '@pop' } },
      { regex: /'/, action: { token: 'string' } },
    ],

    tripleDouble: [
      { regex: /\$\{[^}]*\}/, action: { token: 'variable' } },
      { regex: /\$[a-zA-Z_]\w*/, action: { token: 'variable' } },
      { regex: /[^\\"$]+/, action: { token: 'string' } },
      { regex: /\\[^\n]/, action: { token: 'string.escape' } },
      { regex: /"""/, action: { token: 'string', next: '@pop' } },
      { regex: /"/, action: { token: 'string' } },
    ],

    regexp: [
      { regex: /[^\\/]+/, action: { token: 'regexp' } },
      { regex: /\\[^\n]/, action: { token: 'regexp.escape' } },
      { regex: /\//, action: { token: 'regexp', next: '@pop' } },
      { regex: /./, action: { token: 'regexp' } },
    ],
  },
};

const storeKey = 'axelor.editor.v1:' + location.pathname;
let font = 14, wrap = false;
try {
  const s = JSON.parse(localStorage[storeKey]);
  if (Number.isInteger(s.font) && s.font>=10 && s.font<=28) font = s.font;
  wrap = s.wrap === true;
} catch {}

const paths = {
  data:'M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0M3 6v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0',
  code:'M7 6l-5 6 5 6m10-12 5 6-5 6M14 4l-4 16',
  less:'M5 12h14', more:'M5 12h14M12 5v14',
  wrap:'M3 5h18M3 11h13a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M3 17h4',
  reset:'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  exit:'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6m0-10v.4',
  close:'M6 6l12 12M6 18 18 6',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6'
};

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns,'svg');
  const path = document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',paths[name]);
  svg.append(path);
  return svg;
}

function el(tag,cls='',text='') {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.textContent = text;
  if (tag === 'button') node.type = 'button';
  return node;
}

function tool(name,title,fn) {
  const b = el('button');
  b.title = title;
  b.setAttribute('aria-label',title);
  b.append(icon(name));
  b.onclick = e => { e.stopPropagation(); fn(); };
  return b;
}

function about(panel,trigger) {
  const dlg = el('dialog','axp-about');
  dlg.setAttribute('aria-label','À propos de l’éditeur de code amélioré');
  const head = el('header');
  head.append(icon('code'),el('strong','','Éditeur de code amélioré'),
    el('small','','v1.6.0'),tool('close','Fermer',()=>dlg.close()));
  const guide = el('div','axp-guide');
  function entry(title,description) {
    guide.append(el('strong','',title),el('p','',description));
  }
  entry('Ce que l’extension ajoute à Axelor',
    'La coloration Groovy fonctionne dans les champs Groovy et les blocs CDATA des scripts Groovy en XML. Le libellé XML + Groovy apparaît dès que le script contient du texte.');
  entry('Aide à la rédaction',
    'Après $response, $request ou $em, tapez un point pour afficher les méthodes proposées. Survolez un nom pour lire son aide. Dans une action Axelor, $em nécessite transactional="true".');
  entry('Variables et dépôts',
    'Tapez __ pour découvrir les variables de contexte. Dans un action-script, la proposition __user__ insère $request.getUser(). Après __repo__(, choisissez une classe. Dans .all().filter("self.…"), tapez un point après self ou une relation pour afficher ses champs. Ctrl + Espace relance les suggestions. Les modèles et champs sont fournis par Axelor selon vos droits. Après une fiche, tapez un point pour proposer ses champs, ses getters et ses setters. Les signatures sont déduites des métadonnées. Les méthodes Java personnalisées ne sont pas recensées.');
  entry('Aperçu des données',
    'Maintenez Alt et survolez __user__ ou $request.getUser() pour lire votre session. Placez le curseur sur __repo__(…) et cliquez sur le cylindre de la barre ou utilisez le menu contextuel. Choisissez le champ et cliquez sur Afficher. L’onglet Utilisateur connecté présente votre session. Aucun extrait ni filtre du code n’est exécuté.');
  entry('Complétion des requêtes',
    'Utilisez self. dans filter, un nom de champ sans self. dans select et order, et le préfixe - pour un tri décroissant. bind propose les paramètres nommés du filtre. update propose les champs directs. Après fetch(), les suggestions concernent une liste. Après fetchOne(), elles concernent une fiche. Les appels simples sont suivis selon leur type de retour, par exemple getName().trim(). Les variables locales et les boucles simples sont reconnues dans les 250 dernières lignes.');
  entry('Modèle du contexte',
    'Pour préciser le modèle de $response ou d’une action sans modèle, ouvrez le bouton de données, puis Dépôt. Choisissez un modèle et cliquez sur Utiliser pour les suggestions. Effacer rétablit la détection automatique. Le choix reste en mémoire pour cet éditeur.');
  entry('Champs et actions XML',
    'Dans les attributs de modèle, champ, action ou vue, utilisez Ctrl + Espace. Les recherches d’actions et de vues envoient le début du nom à cette instance Axelor et proposent jusqu’à 80 résultats. Précisez le nom pour affiner la liste.');
  entry('Réglages de l’éditeur',
    'Ajustez la police de 10 à 28 px, activez le retour à la ligne ou passez en plein écran. La réinitialisation rétablit 14 px et désactive le retour automatique.');
  guide.append(el('strong','','Raccourcis utiles dans Monaco'));
  for (const [key,label] of [['Ctrl + Espace','Afficher les suggestions'],['Tab','Passer au paramètre suivant dans un extrait'],['Échap','Quitter le plein écran ou fermer cette fenêtre']]) {
    const row = el('div','axp-key');
    row.append(el('kbd','',key),el('span','',label));
    guide.append(row);
  }
  guide.append(el('p','axp-private','L’extension enregistre uniquement la taille de police et le retour à la ligne dans ce navigateur. Elle ne transmet aucun code à un service externe et ne lance aucun script.'));
  const library = el('div','axp-library');
  const field = el('label','axp-search');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Rechercher un extrait…';
  input.setAttribute('aria-label','Rechercher un extrait');
  field.append(icon('search'),input);
  const status = el('p','axp-status');
  status.setAttribute('aria-live','polite');
  library.append(field,status);
  const normalize = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const rows = [];
  for (const [lang,templates] of [['Groovy',GROOVY_SNIPPETS],['XML',xmlSnippets]]) {
    for (const [name,body] of templates) {
      const d = el('details');
      const summary = el('summary');
      summary.append(el('code','',name),el('small','',lang));
      const preview = body.replace(/\$\{(\d+)(?::([^}]*))?\}|#(\d+)/g,
        (_,a,label,b)=>label || ((a||b)==='0'?'▏':'‹'+(a||b)+'›'));
      d.append(summary,el('pre','',preview));
      if (body.startsWith('$em')) d.append(el('p','',help.$em));
      library.append(d);
      rows.push([d,normalize(lang+' '+name+' '+preview)]);
    }
  }
  function filter() {
    const terms = normalize(input.value).trim().split(/\s+/);
    let n = 0;
    for (const [row,text] of rows) {
      row.hidden = !terms.every(t=>text.includes(t));
      if (!row.hidden) n++;
    }
    status.textContent = n ? n+' extrait'+(n>1?'s':'')+' · Tapez le nom dans Monaco puis utilisez Ctrl + Espace. Les numéros indiquent l’ordre de saisie avec Tab.' : 'Aucun extrait trouvé. Essayez « XML » ou « query ».';
  }
  input.oninput = filter;
  filter();
  const tabs = el('div','axp-tabs');
  const a = el('button','','À propos'), b = el('button','','Extraits ('+rows.length+')');
  tabs.append(a,b);
  const content = el('div','axp-content');
  content.append(guide,library);
  function show(list) {
    guide.hidden = list;
    library.hidden = !list;
    a.setAttribute('aria-pressed',String(!list));
    b.setAttribute('aria-pressed',String(list));
    content.scrollTop = 0;
    if (list) input.focus();
  }
  a.onclick = ()=>show(false);
  b.onclick = ()=>show(true);
  show(false);
  dlg.append(head,tabs,content);
  dlg.addEventListener('keydown',e=>{
    e.stopPropagation();
    if (e.key==='Escape') { e.preventDefault(); dlg.close(); }
    if (e.key==='Enter' && e.target===input) e.preventDefault();
  });
  dlg.addEventListener('click',e=>e.stopPropagation());
  dlg.onclose = ()=>{ dlg.remove(); trigger.focus(); };
  panel.append(dlg);
  dlg.showModal();
}

// Aperçu explicite, sans interprétation de code ni conservation des lignes.
function inspectData(panel,trigger,ed) {
  if (panel.querySelector('dialog[open]')) return;
  const hint = cursorRepo(ed) || contexts.get(ed.getModel()) || '';
  const dlg = el('dialog','axp-about axp-inspect');
  dlg.setAttribute('aria-label','Aperçu des données Axelor');
  const head = el('header');
  head.append(icon('data'),el('strong','','Aperçu des données'),el('small','','Lecture seule'),
    tool('close','Fermer',()=>dlg.close()));
  const tabs = el('div','axp-tabs');
  const me = el('button','','Utilisateur connecté');
  const repo = el('button','','Dépôt');
  tabs.append(me,repo);
  const body = el('div','axp-content');
  const note = el('p','axp-status');
  note.setAttribute('aria-live','polite');
  const results = el('div','axp-results');
  const picker = el('div','axp-picker');
  function control(tag,label) {
    const field = el('label','',label);
    const input = el(tag);
    input.setAttribute('aria-label',label);
    field.append(input);
    picker.append(field);
    return input;
  }
  const filter = control('input','Rechercher un modèle');
  filter.type = 'search';
  filter.autocomplete = 'off';
  filter.placeholder = 'Nom ou package';
  const model = control('select','Modèle');
  const sourceModel=ed.getModel();
  const contextBar=el('div','axp-context');
  const apply=el('button','','Utiliser pour les suggestions');
  const clear=el('button','','Effacer');
  apply.dataset.axpContext='1';
  clear.dataset.axpClear='1';
  const current=el('span');
  contextBar.append(current,apply,clear);
  function contextState() {
    const active=contexts.get(sourceModel);
    current.textContent=active?'Contexte : '+active:'Contexte automatique';
    apply.disabled=!sourceModel || !model.value || !list.includes(model.value) || active===model.value;
    clear.hidden=!active;
  }
  function selectContext(value) {
    if (!sourceModel || ed.getModel()!==sourceModel) return;
    if (value) contexts.set(sourceModel,value);
    else contexts.delete(sourceModel);
    for (const [editor,refresh] of bars) if (editor.getModel()===sourceModel) refresh();
    contextState();
  }
  apply.onclick=()=>{ if (list.includes(model.value)) selectContext(model.value); };
  clear.onclick=()=>selectContext(null);
  picker.append(contextBar);
  const field = control('select','Champ affiché avec l’identifiant');
  const id = control('input','Identifiant facultatif');
  id.inputMode = 'numeric';
  id.autocomplete = 'off';
  id.placeholder = 'Tous';
  const run = el('button','axp-run','Afficher');
  picker.append(run);
  const footer = el('div','axp-pages');
  const prev = el('button','','Précédent');
  const next = el('button','','Suivant');
  footer.append(prev,next);
  const info = el('p','axp-private','Les données proviennent de votre session Axelor. Les filtres et les expressions de l’éditeur ne sont jamais exécutés.');
  body.append(picker,note,results,footer,info);
  dlg.append(head,tabs,body);
  let list=[], columns=[], generation=0, controller, offset=0;
  function reset(text='') {
    generation++;
    controller?.abort();
    results.replaceChildren();
    note.textContent=text;
    footer.hidden=true;
  }
  function table(headers,rows) {
    const table = el('table');
    const tr = table.createTHead().insertRow();
    for (const h of headers) tr.append(el('th','',h));
    const tbody = table.createTBody();
    for (const values of rows) {
      const row = tbody.insertRow();
      for (const value of values) {
        const s = value==null || typeof value==='object' ? '–' : String(value);
        row.insertCell().textContent = s.length>240 ? s.slice(0,240)+'…' : s;
      }
    }
    results.replaceChildren(table);
  }
  function option(value,title) {
    const opt = el('option','',title);
    opt.value = value;
    return opt;
  }
  async function choose() {
    const name=model.value;
    contextState();
    reset();
    run.disabled = true;
    id.disabled = field.disabled = true;
    columns=[];
    field.replaceChildren(option('','Identifiant seul'));
    if (!name || !list.includes(name)) return;
    const seq = generation;
    note.textContent = 'Chargement des champs…';
    try {
      const fs = await fields(name);
      if (generation!==seq) return;
      columns = fs.filter(f=>f.name!=='id' && !f.large && !f.target &&
        /^(STRING|BOOLEAN|INTEGER|LONG|DOUBLE|DECIMAL|DATE|TIME|DATETIME|ENUM)$/.test(f.type));
      for (const f of columns) field.append(option(f.name,f.name+' · '+f.label));
      field.value=columns.find(f=>f.primary)?.name || '';
      note.textContent = 'Cliquez sur Afficher pour lire jusqu’à 10 lignes.';
      id.disabled = field.disabled = run.disabled = false;
    } catch (e) { if (seq===generation) note.textContent=e.message; }
  }
  function populate(preferred='') {
    const q=filter.value.trim().toLowerCase();
    const names=list.filter(n=>n.toLowerCase().includes(q));
    model.replaceChildren(option('',names.length?'Choisir un modèle…':'Aucun modèle'));
    const frag = document.createDocumentFragment();
    for (const n of names) frag.append(option(n,simple(n)+' · '+n));
    model.append(frag);
    model.value = names.includes(preferred)?preferred:(q && names.length===1 ? names[0]:'');
    choose();
  }
  async function load(start) {
    const name=model.value, key=field.value, raw=id.value.trim();
    if (run.disabled || !list.includes(name) || (key && !columns.some(f=>f.name===key))) return;
    reset('Lecture en cours…');
    if (raw && (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)))) {
      note.textContent='Saisissez un identifiant entier positif.'; return;
    }
    const seq = generation;
    controller = new AbortController();
    const names = key ? ['id',key] : ['id'];
    const data = raw ? {_domain:'self.id = :axpId',_domainContext:{axpId:Number(raw)}} : {};
    try {
      const j = await api('rest/'+encodeURIComponent(name)+'/search',{
        fields:names,limit:raw?1:10,offset:start,sortBy:['id'],data
      },controller.signal);
      if (generation!==seq || !dlg.open) return;
      if (!Array.isArray(j.data ?? [])) throw Error('Format de résultat inattendu.');
      const rows=(j.data || []).slice(0,10).filter(r=>r && (!raw || String(r.id)===raw));
      offset=start;
      note.textContent=rows.length?'Lignes '+(start+1)+' à '+(start+rows.length)+
        (Number.isFinite(j.total)?' sur '+j.total:''):'Aucun enregistrement accessible.';
      if (rows.length) table(names,rows.map(r=>names.map(k=>r[k])));
      prev.disabled=!start;
      next.disabled=raw!=='' || (Number.isFinite(j.total) ? start+10>=j.total : rows.length<10);
      footer.hidden=prev.disabled && next.disabled;
    } catch (e) { if (generation===seq) note.textContent=e.message; }
  }
  async function show(isRepo) {
    reset('Chargement…');
    const seq=generation;
    me.setAttribute('aria-pressed',String(!isRepo));
    repo.setAttribute('aria-pressed',String(isRepo));
    picker.hidden=!isRepo;
    run.disabled=true;
    try {
      if (isRepo) {
        filter.value=''; id.value=''; list=[]; contextState();
        model.replaceChildren();field.replaceChildren();
        filter.disabled=model.disabled=id.disabled=field.disabled=true;
        const all=await models();
        if (seq!==generation) return;
        filter.disabled=model.disabled=false;
        list=all;
        const chosen=resolveModel(list,hint);
        populate(chosen);
        if (!chosen) note.textContent=hint?'Modèle ambigu ou inaccessible. Choisissez un modèle.':'Choisissez un modèle accessible.';
      } else {
        controller=new AbortController();
        const {user}=await api('public/app/info',null,controller.signal);
        if (seq!==generation || !dlg.open) return;
        if (!user?.login) throw Error('Aucun utilisateur connecté.');
        note.textContent='Utilisateur de cette session. Dans un action-script, utilisez $request.getUser().';
        table(['Propriété','Valeur'],[
          ['Identifiant',user.id],['Nom',user.name],['Connexion',user.login],
          ['Groupe',user.group],['Langue',user.lang]
        ].filter(([,v])=>v!=null));
      }
    } catch(e) { if (generation===seq) note.textContent=e.message; }
  }
  filter.oninput=()=>populate();
  model.onchange=choose;
  field.onchange=id.oninput=()=>reset();
  run.onclick=()=>load(0);
  prev.onclick=()=>load(Math.max(0,offset-10));
  next.onclick=()=>load(offset+10);
  me.onclick=()=>show(false);
  repo.onclick=()=>show(true);
  function close() { if (dlg.open) dlg.close(); }
  function visibility() { if (document.hidden) close(); }
  function cleanup() {
    reset();
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('hashchange',close);
    window.removeEventListener('pagehide',close);
    dlg.remove();
    if (trigger.isConnected) trigger.focus();
  }
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('hashchange',close);
  window.addEventListener('pagehide',close);
  dlg.addEventListener('keydown',e=>{
    e.stopPropagation();
    if (e.key==='Escape') { e.preventDefault(); close(); }
    if (e.key==='Enter' && e.target.tagName==='INPUT') {
      e.preventDefault();
      if (e.target===id) load(0);
    }
  });
  dlg.addEventListener('click',e=>e.stopPropagation());
  dlg.onclose=cleanup;
  panel.append(dlg);
  dlg.showModal();
  show(!!hint);
}

const bars = new Map();
function preferences() {
  try { localStorage[storeKey] = JSON.stringify({font,wrap}); } catch {}
  for (const update of bars.values()) update();
}

function toolbar(m,ed) {
  if (bars.has(ed) || ed.isDisposed?.()) return;
  const host = ed.getContainerDomNode?.() || ed.getDomNode()?.parentElement;
  const panel = host?.parentElement;
  if (!panel || panel.tagName !== 'SECTION') return;
  const bar = el('div','axp-tools');
  bar.setAttribute('role','group');
  bar.setAttribute('aria-label','Éditeur de code');
  const label = el('strong');
  const lang = el('div','axp-lang');
  lang.append(icon('code'),label);
  const zoom = el('div','axp-zoom'), value = el('span');
  const minus = tool('less','Réduire la police',()=>{ font=Math.max(10,font-1); preferences(); });
  const plus = tool('more','Agrandir la police',()=>{ font=Math.min(28,font+1); preferences(); });
  zoom.append(minus,value,plus);
  const toggle = tool('wrap','Retour automatique à la ligne',()=>{ wrap=!wrap; preferences(); });
  const reset = tool('reset','Rétablir les réglages',()=>{ font=14; wrap=false; preferences(); });
  const full = tool('full','Plein écran',async()=>{
    try {
      if (document.fullscreenElement === panel) await document.exitFullscreen();
      else await panel.requestFullscreen();
      ed.focus();
    } catch {
      full.title = 'Plein écran indisponible dans ce navigateur';
    }
  });
  const info = tool('info','À propos et extraits',()=>about(panel,info));
  info.setAttribute('aria-haspopup','dialog');
  const inspect = tool('data','Aperçu des données',()=>inspectData(panel,inspect,ed));
  inspect.dataset.axpInspect='1';
  inspect.setAttribute('aria-haspopup','dialog');
  bar.append(lang,zoom,toggle,reset,el('span','axp-divider'),full,inspect,info);
  const action = ed.addAction?.({
    id:'axelor.plus.inspect', label:'Axelor · Aperçu des données',
    contextMenuGroupId:'navigation',contextMenuOrder:10,
    run:()=>inspectData(panel,inspect,ed)
  });
  panel.classList.add('axp-panel');
  host.classList.add('axp-host');
  host.before(bar);
  function layout() {
    requestAnimationFrame(()=>{ if (bars.has(ed)) ed.layout(); });
  }
  function size() {
    const active = document.fullscreenElement === panel;
    full.replaceChildren(icon(active?'exit':'full'));
    full.title = active?'Quitter le plein écran':'Plein écran';
    full.setAttribute('aria-label',full.title);
    layout();
  }
  function title() {
    const id = ed.getModel()?.getLanguageId();
    label.textContent = id===ACTION_XML_LANG?'XML + Groovy':id==='groovy'?'Groovy':
      id==='xml'?'XML':id || 'Code';
    const selected=contexts.get(ed.getModel());
    if (selected) label.textContent+=' · '+simple(selected);
    lang.title = selected || label.textContent;
  }
  function update() {
    ed.updateOptions({fontSize:font, wordWrap:wrap?'on':'off'});
    value.textContent = font+' px';
    toggle.setAttribute('aria-pressed',String(wrap));
    minus.disabled = font<=10;
    plus.disabled = font>=28;
    title();
    layout();
  }
  bars.set(ed,update);
  document.addEventListener('fullscreenchange',size);
  ed.onDidDispose(()=>{
    document.removeEventListener('fullscreenchange',size);
    action?.dispose?.();
    panel.querySelector('.axp-about[open]')?.close();
    bars.delete(ed);
    bar.remove();
    host.classList.remove('axp-host');
    panel.classList.remove('axp-panel');
  });
  ed.onDidChangeModel?.(()=>{watch(m,ed.getModel()); title();});
  ed.onDidChangeModelLanguage?.(title);
  watch(m,ed.getModel());
  ed.updateOptions(ENHANCED_OPTIONS);
  update();
}

function setup(m) {
  if (!m?.editor?.onDidCreateEditor || !m.languages || m.__axelorPlusInit) return;
  const L = m.languages;
  const has = id => L.getLanguages().some(l=>l.id===id);
  const pairs = ['{}','[]','()', "''",'""'].map(s=>({open:s[0],close:s[1]}));
  if (!has(GROOVY_LANG)) {
    L.register({id:GROOVY_LANG,aliases:['Groovy'],extensions:['.groovy','.gvy','.gy','.gsh']});
    L.setMonarchTokensProvider(GROOVY_LANG,groovyGrammar);
    L.setLanguageConfiguration(GROOVY_LANG,{
      comments:{lineComment:'//',blockComment:['/*','*/']},
      brackets:[['{','}'],['[',']'],['(',')']],
      autoClosingPairs:[...pairs,{open:'/*',close:'*/'}],surroundingPairs:pairs,
      indentationRules:{increaseIndentPattern:/[({[]\s*$/,decreaseIndentPattern:/^\s*[)\]}]/}
    });
  }
  if (!has(ACTION_XML_LANG)) L.register({id:ACTION_XML_LANG,aliases:['XML Axelor']});
  L.setMonarchTokensProvider(ACTION_XML_LANG,{tokenPostfix:'.xml',ignoreCase:true,tokenizer});
  L.setLanguageConfiguration(ACTION_XML_LANG,{
    comments:{blockComment:['<!--','-->']},
    brackets:[['<','>'],['{','}'],['[',']'],['(',')']],
    autoClosingPairs:[...pairs,{open:'<',close:'>'}],surroundingPairs:pairs,
    indentationRules:{
      increaseIndentPattern:/(?:<[\w:.-]+(?:\s[^>]*)?(?<!\/)>|[({[])\s*$/,
      decreaseIndentPattern:/^\s*(?:<\/|[)\]}])/
    }
  });
  providers(m);
  const css = document.createElement('style');
  css.textContent = `
    .axp-panel{
      --axp-ink:var(--bs-body-color,CanvasText); --axp-bg:var(--bs-body-bg,Canvas);
      --axp-line:var(--bs-border-color,color-mix(in srgb,var(--axp-ink) 20%,var(--axp-bg)));
      --axp-soft:color-mix(in srgb,var(--axp-ink) 5%,var(--axp-bg));
      --axp-accent:color-mix(in srgb,var(--bs-primary,#337ae0) 58%,var(--axp-ink));
      flex-direction:column!important;min-width:0;box-sizing:border-box;
      border:1px solid var(--axp-line);border-radius:var(--bs-border-radius,6px);
      container-type:inline-size;background:var(--axp-bg);
    }
    .axp-panel .axp-host{flex:1 1 0%!important;min-height:0;width:100%!important;
      box-sizing:border-box;border-radius:0 0 5px 5px;border-color:transparent}
    .axp-panel .axp-host[class*="_invalid_"]{border-color:var(--bs-danger,currentColor)}
    .axp-panel:focus-within{border-color:var(--axp-accent)}
    .axp-panel:fullscreen{width:100vw!important;height:100vh!important;border-radius:0}
    .axp-tools,.axp-about{color:var(--axp-ink);font:13px/1.45 system-ui,sans-serif;text-align:left}
    .axp-tools,.axp-lang,.axp-zoom,.axp-about header,.axp-tabs,.axp-search,.axp-key{
      display:flex;align-items:center;gap:6px}
    .axp-tools{flex:none;width:100%;padding:4px 8px;gap:3px;box-sizing:border-box;
      white-space:nowrap;overflow-x:auto;background:var(--axp-soft);
      border-bottom:1px solid var(--axp-line);border-radius:inherit;border-bottom-left-radius:0;border-bottom-right-radius:0}
    .axp-lang{margin-right:auto;min-width:0;padding:0 6px 0 3px}
    .axp-lang strong{font-weight:600;overflow:hidden;text-overflow:ellipsis}
    .axp-tools svg,.axp-about svg{width:16px;height:16px;fill:none;stroke:currentColor;
      stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round;flex:none}
    .axp-lang svg,.axp-about header>svg{color:var(--axp-accent);width:19px;height:19px}
    .axp-tools button,.axp-about button{display:inline-grid;place-items:center;flex:none;
      width:28px;height:28px;padding:0;cursor:pointer;background:transparent;
      border:0;border-radius:4px;color:inherit;font:inherit}
    .axp-zoom{flex:none;gap:0;box-shadow:0 0 0 1px var(--axp-line);border-radius:5px;
      margin:0 6px 0 2px;background:var(--axp-bg);font-size:12px;font-variant-numeric:tabular-nums}
    .axp-zoom span{text-align:center;width:40px}
    .axp-divider{height:18px;border-left:1px solid var(--axp-line);margin:0 4px}
    .axp-tools button:hover,.axp-about button:hover,.axp-about summary:hover{background:color-mix(in srgb,currentColor 9%,transparent)}
    .axp-tools button[aria-pressed=true]{color:var(--axp-accent);
      background:color-mix(in srgb,var(--axp-accent) 15%,var(--axp-bg));box-shadow:inset 0 0 0 1px currentColor}
    .axp-tools button:disabled{opacity:.42;cursor:default}
    .axp-tools button:focus-visible,.axp-about :focus-visible{outline:2px solid var(--axp-accent);outline-offset:-2px}
    @container(max-width:445px){
      .axp-tools{gap:1px;padding:4px}.axp-lang svg,.axp-divider{display:none}
      .axp-tools button{width:26px}.axp-zoom{margin-right:3px}.axp-lang{font-size:12px}
    }
    @container(max-width:355px){.axp-tools{flex-wrap:wrap}.axp-lang{flex-basis:100%}}
    .axp-about{position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(560px,94vw);
      max-width:94vw;max-height:88vh;max-height:88dvh;overflow:hidden;padding:0;
      border-radius:12px;border:1px solid var(--axp-line);background:var(--axp-bg);
      box-shadow:0 18px 70px #0004;font-size:14px;white-space:normal}
    .axp-about[open]{display:flex;flex-direction:column}
    .axp-about::backdrop{background:rgb(10 18 30 / .45)}
    .axp-about header{padding:16px 18px 8px;gap:10px;font-size:17px}
    .axp-about header small,.axp-about summary small{font-size:12px;font-weight:400}
    .axp-about header button{margin-left:auto}
    .axp-tabs{padding:0 18px;border-bottom:1px solid var(--axp-line);gap:18px}
    .axp-tabs button{width:auto;height:38px;border-radius:0;padding:0 3px;border-bottom:2px solid transparent}
    .axp-tabs button[aria-pressed=true]{color:var(--axp-accent);font-weight:600;border-color:currentColor}
    .axp-content{padding:18px 21px;overflow:auto;overscroll-behavior:contain}
    .axp-about p{margin:4px 0 16px}
    .axp-key{margin:6px 0;gap:10px}
    .axp-key kbd{background:var(--axp-soft);border:1px solid var(--axp-line);padding:2px 6px;
      border-radius:4px;color:inherit;white-space:nowrap;font-size:12px}
    .axp-about .axp-private{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--axp-line);font-size:13px}
    .axp-search{position:sticky;top:-18px;margin:0 0 10px;padding:0 10px;gap:8px;
      background:var(--axp-bg);border-radius:6px;border:1px solid var(--axp-line);z-index:1}
    .axp-search:focus-within{border-color:var(--axp-accent)}
    .axp-search input{font:inherit;color:inherit;background:transparent;border:0;min-width:0;width:100%;padding:9px 0;outline:none!important}
    .axp-search input::placeholder{color:color-mix(in srgb,var(--axp-ink) 72%,var(--axp-bg))}
    .axp-status{font-size:13px}
    .axp-about details{border-top:1px solid var(--axp-line)}
    .axp-about summary{display:list-item;padding:9px 4px;cursor:pointer}
    .axp-about summary small{float:right}
    .axp-about code,.axp-about pre{font:13px/1.55 Consolas,monospace;color:inherit}
    .axp-about pre{background:var(--axp-soft);border-radius:6px;padding:10px;margin:0 0 10px;
      white-space:pre-wrap;overflow-wrap:anywhere;tab-size:2}
    .axp-inspect{width:min(670px,94vw)}
    .axp-inspect :is(.axp-picker,.axp-pages)[hidden]{display:none}
    .axp-inspect .axp-picker{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px}
    .axp-inspect label{font-size:13px;font-weight:600;min-width:0}
    .axp-inspect label:nth-child(-n+2){grid-column:1/-1}
    .axp-inspect input,.axp-inspect select{display:block;width:100%;height:36px;margin-top:5px;
      border:1px solid var(--axp-line);border-radius:5px;box-sizing:border-box;font:400 14px system-ui;
      padding:0 9px;color:inherit;background:var(--axp-bg)}
    .axp-inspect input::placeholder{color:color-mix(in srgb,var(--axp-ink) 70%,var(--axp-bg))}
    .axp-inspect .axp-pages{display:flex;justify-content:space-between;margin-top:12px}
    .axp-inspect .axp-content button{width:auto;min-width:92px;height:34px;padding:0 14px;
      justify-self:start;border:1px solid var(--axp-line)}
    .axp-inspect .axp-content button:disabled{opacity:.5;cursor:default}
    .axp-context{display:flex;align-items:center;gap:7px;flex-wrap:wrap;grid-column:1/-1;
      font-size:13px;border-bottom:1px solid var(--axp-line);padding:0 0 12px}
    .axp-context span{margin-right:auto;overflow-wrap:anywhere;min-width:0}
    .axp-inspect .axp-context button{font-size:13px;min-width:0;height:auto;padding:6px 9px}
    .axp-inspect .axp-context button[hidden]{display:none}
    .axp-inspect .axp-run{font-weight:600;color:var(--axp-accent);background:var(--axp-soft)}
    .axp-inspect table{border-collapse:collapse;width:100%;font-size:13px;text-align:left;color:inherit}
    .axp-inspect th{background:var(--axp-soft)}
    .axp-inspect td,.axp-inspect th{padding:8px 10px;border-bottom:1px solid var(--axp-line);
      white-space:pre-wrap;overflow-wrap:anywhere;vertical-align:top}
    .axp-results{max-width:100%;overflow:auto}
    .axp-inspect .axp-tabs{flex-wrap:wrap;row-gap:0}
    @media(max-width:480px){.axp-inspect .axp-picker{grid-template-columns:1fr}}
    @media print{
      .axp-panel .axp-tools,.axp-panel .axp-about[open],.axp-about::backdrop{display:none!important}
      .axp-panel{border:0;background:transparent;container-type:normal}
    }
  `;
  document.head.append(css);
  m.__axelorPlusInit = true;
  document.addEventListener('keydown',e=>{ if (e.key==='Alt') setAlt(true); },true);
  document.addEventListener('keyup',e=>{ if (e.key==='Alt') setAlt(false); },true);
  window.addEventListener('blur',()=>{ setAlt(false); });
  window.addEventListener('pageshow',clearCatalog);
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) clearCatalog(); });
  const attach = ed => {
    try { toolbar(m,ed); }
    catch (err) { console.warn('[Axelor CodeEditor+] Barre indisponible',err); }
  };
  m.editor.onDidCreateModel(model=>watch(m,model));
  m.editor.onDidCreateEditor(ed=>queueMicrotask(()=>attach(ed)));
  m.editor.getModels?.().forEach(model=>watch(m,model));
  m.editor.getEditors?.().forEach(attach);
}

function init(m) {
  try { setup(m); }
  catch (err) { console.warn('[Axelor CodeEditor+] Initialisation impossible',err); }
}
function boot() {
  if (!document.querySelector('link[href*="ws/public/app/icon"]')) return;
  if (window.monaco?.editor?.onDidCreateEditor) return init(window.monaco);
  const d = Object.getOwnPropertyDescriptor(window,'monaco');
  if (!d || (d.configurable && d.writable && d.value === undefined)) {
    Object.defineProperty(window,'monaco',{
      configurable:true,enumerable:true,
      get:()=>undefined,
      set(value) {
        Object.defineProperty(window,'monaco',{
          value,writable:true,configurable:true,enumerable:true
        });
        init(value);
      }
    });
  }
  document.addEventListener('load',e=>{
    if (e.target.tagName === 'SCRIPT' && window.monaco) init(window.monaco);
  },true);
}
if (document.querySelector('link[href*="ws/public/app/icon"]')) boot();
else if (document.readyState === 'loading') {
  document.addEventListener('readystatechange',boot,{once:true});
} else boot();
