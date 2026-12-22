// Test local, sans navigateur ni connexion à Axelor. Node.js 20 ou plus récent.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
(async()=>{
const document=Object.assign(new EventTarget(),{cookie:'CSRF-TOKEN=ok',head:{append(){}},querySelector:()=>true,createElement:()=>({})});
const window=new EventTarget(),location={href:'http://localhost:8080/a/',pathname:'/a/'};
let text=['<form/>'],lang='xml',content,dispose,methods={},hovers={},grammars={},options={readOnly:true},version=0,deny=false,changed;
const model={getVersionId:()=>version,getLanguageId:()=>lang,getLineCount:()=>text.length,getLineContent:i=>text[i-1],onDidChangeContent:fn=>content=fn,onWillDispose:()=>{},onDidChangeLanguage:()=>{}};
const editor={getPosition:()=>({lineNumber:1,column:1}),getModel:()=>model,getDomNode:()=>document.querySelector('.monaco-editor'),updateOptions:o=>Object.assign(options,o),layout(){},onDidDispose:f=>dispose=f,onDidChangeModel(){},onDidChangeModelLanguage:f=>changed=f,focus(){}};
const m={editor:{getEditors:()=>[],getModels:()=>[model],onDidCreateEditor(){},onDidCreateModel(){},setModelLanguage:(x,id)=>{lang=id;changed?.()}},languages:{getLanguages:()=>[],register(){},setMonarchTokensProvider:(k,v)=>grammars[k]=v,setLanguageConfiguration(){},registerCompletionItemProvider:(k,p)=>methods[k]=p,registerHoverProvider:(k,p)=>hovers[k]=p,CompletionItemKind:{Method:1,Field:2,Snippet:3,Variable:4},CompletionItemInsertTextRule:{InsertAsSnippet:4},IndentAction:{}}};
const calls=[],models=['com.axelor.auth.db.User','org.test.Person','org.test.Team','org.other.Team'];
const fetch=async(u,opt={})=>{
const url=String(u),body=opt.body&&JSON.parse(opt.body);calls.push({url,body,csrf:opt.headers?.['X-CSRF-Token']});
let data,extra={};
if(url.endsWith('/info'))extra.user={login:'demo',id:10,name:'Utilisateur',group:'Exemple',technical:true};
else if(url.endsWith('/models'))data=models;
else if(url.endsWith('/fields/org.test.Team'))data={fields:[{name:'teamName',type:'STRING',nameColumn:true}]};
else if(url.includes('/fields/'))data={fields:[{name:'id',type:'LONG'},{name:'name',type:'STRING',title:'Nom',nameColumn:true},{name:'code',type:'STRING',selectionList:[{value:'enabled',title:'Activé'}]},{name:'teams',type:'ONE_TO_MANY',target:'org.test.Team'},{name:'team',type:'MANY_TO_ONE',target:'org.test.Team'},{name:'amount',type:'DECIMAL'},{name:'date',type:'DATE'},{name:'locked',type:'BOOLEAN',readonly:true},{name:'label',type:'STRING',virtual:true},{name:'groups',type:'MANY_TO_MANY',target:'org.test.Team'},{name:'password',password:true,type:'STRING'},{name:'token',type:'STRING'},{name:'hiddenField',hidden:true,type:'STRING'}]};
else if(url.includes('MetaView/search'))data=[{name:'person-list',model:'org.test.Person',type:'grid'}];
else if(url.includes('MetaAction/search'))data=[{name:'person.run'}];
else if(url.endsWith('/search')){data=[{id:7,name:'<img onerror=alert()>',code:'row',password:'nope'}];extra.total=23}
else throw Error('unexpected '+url);
return {ok:!deny,status:deny?403:200,headers:{get:()=>'application/json'},json:async()=>({status:0,data,...extra})}
}

const scriptSource=fs.readFileSync(require('node:path').join(__dirname,'../dist/axelor-codeeditor.user.js'),'utf8');
vm.runInNewContext(scriptSource,{document,window,location,localStorage:{},URL,fetch,AbortController,setTimeout,clearTimeout,console});
window.monaco=m;
const wait=(n=50)=>new Promise(r=>setTimeout(r,n));await wait();
const out={init:calls.length}, fails=[],cases=[];
async function check(s,want,xml=false,no=false){
 const pos=s.indexOf('|'),lines=s.slice(0,pos).split('\n'),p={lineNumber:lines.length,column:lines.at(-1).length+1};version++;
 text=s.replace('|','').split('\n');lang=xml?'xml':'groovy';content({isFlush:true});
 const r=(await methods[lang].provideCompletionItems(model,p)).suggestions;
 const item=r.find(t=>t.label===want);
 if (!!item===no) fails.push([cases.length,s.slice(-56),r.slice(0,2).map(i=>i.label)]);
 cases.push(item);
 return item
}
const base='__repo__(Person).all()',form='<form model="org.test.Person">',view='<action-view model="org.test.Person">';

const repo='__repo__(Person)',person=repo+'.find(id)',items=base+'.fetch(10)';
const test=async(s,label,yes=true)=>check(s+'|',label,false,!yes);
const getter=await test(person+'.','getTeam'),setter=await test(person+'.','setTeam');
if(getter?.kind!==1||getter?.insertText!=='getTeam()'||!getter?.detail.includes('Team')||!getter?.documentation||setter?.insertText!=='setTeam($1)')fails.push('signature');
for (const name of ['getPassword','getToken','setId','setLocked','setLabel','getHiddenField','getLabel','getNotReal'])await test(person+'.',name,false);
for(const [s,label] of [
[person+'?.getTeam()?.','getTeamName'],[person+'.getTeam().teamName.','trim'],[person+'.getTeam().getTeamName().trim().','toLowerCase'],
[person+'.getName().length().','intValue'],[person+'.amount.abs().','multiply'],[person+'.getDate().plusDays(1).','getYear'],[person+'.date.getYear().','toString'],
[person+'.getTeams().','size'],[person+'.teams.','each'], [person+'.groups.','findAll'],[person+'.getTeams().first().','getTeamName'],
[person+'.teams[0].','getTeamName'],[items+'.','collect'],[items+'.get(0).','getTeam'],[items+'.findAll { it.name }.first().','getName'],
[items+'.find { it.name }.','getTeam'],[items+'.each { p -> p.','getName'],[items+'.each { p -> p.getTeam().','getTeamName'],
['String title = something\ntitle.','trim'],['def p = '+person+'\ndef t = p.getTeam()\nt.','getTeamName'],['__user__.','getName'],['$request.getUser().','getName'],
[repo+'.findByIds(ids).first().','getName'],[repo+'.merge(p).','getName'],[repo+'.copy(p,true).','getName'],[base+'.readOnly().','order'],[base+'.count().','longValue'],
[repo+'.','findByIds'],[repo+'.','save'],[repo+'.','copy'],[repo+'.','merge'],[repo+'.','refresh'],[base+'.','cacheable'],[base+'.','autoFlush'],
[base+'.','translate'],[base+'.','readOnly'],[person+'.','getId'],[person+'.','getLocked'],[person+'.','getName']
])await test(s,label);
for (const [s,label] of [[person+'.name.','getName'],[person+'.setTeam(t).','getName'],[person+'.groups.','get'],[person+'.teams.','getTeamName'],[repo+'.','getName'],[base+'.','getName'],['// '+person+'.','getName'],['def a = "other.','getName'],['mystery.','getName'],[person+'.getMissing().','getName'],[person+'.getPassword().','trim'],[person+'.name.','plusDays'],[person+'.getTeam().','getTeam'],[person+'.getTeam(arg).','getTeamName']])await test(s,label,false);
for(const part of ['.filter("self.','.order("','.select("','.update("'])await test(base+part,'getName',false);
await check('<form model="org.test.Person"><field name="|"/>','getName',true,true);
await check('<action-script><script language="groovy"><![CDATA['+person+'.|]]></script></action-script>','getTeam',true);
const before=await check(person+'.getNa|()','getName');
if(before?.insertText!=='getName') fails.push('parentheses');
out.reads=calls.map(c=>c.url.split('/').pop());
const prefix="def p = __repo__(Person).find(id)\n";
for (const [s,label] of [["p.getTeams().find { t -> t.teamName }.","getTeamName"],["p.date.plusMonths(2).","getYear"],["p.getAmount().setScale(2,round).","abs"],["p.getTeam()?.teamName.trim().","substring"],["p.teams.findAll { it.teamName }.","each"],["p.teams.collect { it.teamName }.","size"],["def x = p.teams.first()\nx.","getTeamName"],["List<Person> rows = []\nrows[0].","getTeam"],["Person person\nperson.","getTeam"],["String name\nname.","trim"],["def name = 'x'\nname.","trim"],["def p2 = new Person()\np2.","getTeam"],["def pp = p.teams.find {it.teamName}\npp.","getTeamName"],["p.getTeams().eachWithIndex { row, i -> row.","getTeamName"],["p.team?.getTeamName()?.","trim"],["p.groups.first().","getTeamName"]])await check(prefix+s+'|',label);
for(const [s,label] of [["p.getTeams().collect { it.teamName }.first().","getTeamName"],["p.getTeams().get(0).","getTeam"],["p.name.get(0).","trim"],["p.getTeam().setTeamName(name).","trim"],["p.someMadeUpMethod().","toString"],["p.getTeam().","setId"],["p.getTeam().","getId"],["p.team.getPassword().","trim"],["p.teams.get(0).","getTeams"],["p.teams.getTeamName().","trim"],["p.groups.get(0).","getTeamName"]])await check(prefix+s+'|',label,false,true);
const r=await check(prefix+'p.getTe|','getTeam');
out.sample=r;out.counts=calls.map(c=>c.url.split('/').pop());
assert.equal(calls.some(c=>c.body),false);
assert.equal(calls.length,4);

const order=await check(base+'.order("-na|")','name');
await check(base+'.order("team.|")','teamName');
await check(base+'.filter("self.code = ?", code).order("name").order("-|")','code');
await check(base+'.order("self.|")','name',false,true);
await check(base+'.select("name", "team.|")','teamName');
await check(base+'.update("|", value)','name');
await check(base+'.update("name", "|")','name',false,true);
await check(base+'.filter("self.code = :key and self.name = :label").bind("key",x).bind("|")','label');
await check(base+'.filter("self.name = :label").bind("|")','name',false,true);
await check("def repo = __repo__(Person)\ndef person = repo.find(id)\nperson.|","team");
await check("def q = "+base+"\nq.filter('self.team.|')","teamName");
await check('def items = '+base+'.fetch(10)\nitems.each { row ->\n  row.| }','name');
await check('def items = '+base+'.fetch(10)\nitems.each { row -> }\nrow.|','name',false,true);
await check('def p = '+base+'.fetchOne()\np.teams.each { t -> t.| }','teamName');
await check('def p = '+base+'.fetchOne()\np.team?.|','teamName');
await check('def q = '+base+'\nq.order("-team.|")','teamName');
await check('$response.setAttr("name", "|", true)','readonly');
await check('<action-script><script language="groovy"><![CDATA[def p = $request.context.asType(Person.class)\n$response.setValue("|",x)]]></script></action-script>','name',true);
await check('<form model="|"/>','Person',true);
const code=await check(form+'<field name="|"/>','code',true);
await check(form+'<field name="team" domain="self.|"/>','teamName',true);
await check('<action-attrs model="org.test.Person"><attribute for="|"/>','name',true);
await check('<attribute name="|"/>','required',true);
await check(form+'<field expr="eval: __this__.team.|"/>','teamName',true);
await check(form+'<field name="team" onChange="first, person.|"/>','person.run',true);
await check(view+'<view type="grid" name="|"/>','person-list',true);
await check(view+'<domain>self.|</domain>','team',true);
await check(form+'<!-- <field name="|"/> -->','code',true,true);
await check(base+'.order("name").filter("self.|")','team');
await check('def items = '+base+'.fetch(10)\nitems[0].|','name');
await check('def items = '+base+'.fetch(10)\nitems.each { it.| }','name');
await check('def items = '+base+'.fetch(10)\nfor (p in items) { p.| }','name');
await check(base+'.order("name").order("-team.te|")','teamName');
await check('def grp = __repo__(Person)\n  .all()\n  .filter("self.name = :code")\n  .order("-|")','name');
await check('def rows = '+base+'.fetch()\nrows.collect { item -> item.team.| }','teamName');
await check('def p = '+base+'.fetchOne()\np.team?.teamN|','teamName');
await check('def p = '+base+'.fetchOne()\np = unknown()\np.|','name',false,true);
await check('def p = '+base+'.fetchOne()\nif (ok) {\n def p = __repo__(org.test.Team).find(id)\n}\np.|','name');
await check(base+'.filter("self.name=:name AND self.code=:code").bind("name",x).bind("|")','name',false,true);
await check(base+'.filter("self.name=:name AND self.code=:code").bind("name",x).bind("|")','code');
await check(base+'.select("team.name", "|")','id');
await check(base+'.filter("self.code = :key").order("|")','code');
await check('def r = $em.find(Person.class, id)\nr.|','code');
await check('<form model="org.test.Person"><field domain="self.|" name="team"/>','teamName',true);
await check('<form model="org.test.Person"><field name="team" domain="self.|"/>','teamName',true);
await check('<form model="org.test.Person"><field name="team" onClick="|"/>','person.run',true);
await check('<form model="org.test.Person" onLoad="|"/>','person.run',true);
await check('<form model="org.test.Person"><field name="team" domain="self.|"/>','name',true,true);
await check('<form model="org.test.Person"><field expr="eval: |"/>','name',true);
await check('<action-script><script language="js"><![CDATA[__repo__(Person).all().order("|")]]></script></action-script>','name',true,true);
await check('<action-script><script language="groovy"><![CDATA[__repo__(Person).all().order("|")]]></script></action-script>','name',true);
await check('def p = __repo__(Person).all().fetchOne()\n p.teams[0].|','teamName');
// Les suggestions de domaines passent par le script autonome compilé, sans le pont.
const domain=body=>view+'\n  <domain><![CDATA[\n    '+body+'\n  ]]></domain>\n</action-view>';
const sub='exists (select 1 from Person as p where ';
const beforeDomain=calls.length;
const field=await check(domain('self.team.te|'),'teamName',true);
if(field?.range?.startColumn!==15 || field?.range?.endColumn!==17) fails.push('plage du champ');
for(const [expr,want,absent=false] of [
  ['COALESCE(self.|,false) = false','amount'],
  ['self.amount > :minimum AND self.team.|','teamName'],
  [sub+'p.|)','name'],[sub+'p.team.|)','teamName'],
  ['EXISTS (SELECT 1 FROM org.test.Team t\n WHERE t.|)','teamName'],
  ['exists (select 1 from Person p left join p.team t where t.|)','teamName'],
  [sub+'exists (select 1 from org.test.Team p where p.|))','teamName'],
  [sub+'exists (select 1 from org.test.Team p where 1=1) and p.|)','amount'],
  [sub+'1=1) and p.|','name',true],
  ['exists (select 1 from Team t where t.|)','teamName',true],
  ["self.name = 'a''self.|'","name",true],
  ['-- self.|','name',true],['/* self.| */','name',true],
  ["'from Person p' and p.|",'name',true],
  ['/* from Person p */ p.|','name',true],
  ['self.|','hiddenField',true],['self.|','password',true],
  ['self.|','getTeam',true],[':self.|','name',true]
]) await check(domain(expr),want,true,absent);
await check(view+'<label><![CDATA[self.|]]></label>','name',true,true);
await check(view+'<domain><![CDATA[self.name = :value]]></domain><label><![CDATA[self.|]]></label>','name',true,true);
await check(view+'<domain><![CDATA[self.name = :value]]></domain><script language="groovy"><![CDATA[__repo__(Person).|]]></script>','find',true);
if(calls.slice(beforeDomain).some(c=>c.body)) fails.push('lecture de données dans un domaine');
assert.deepEqual(fails,[]);
const classify = async xml=>{
  text=xml.split('\n');version++;content({isFlush:true});await wait(180);return lang;
};
assert.equal(await classify(domain('self.name = :_name')),'axelor-action-xml');
assert.equal(await classify('<label><![CDATA[self.name = :name]]></label>'),'xml');
assert.equal(await classify('<script language="groovy"><![CDATA[return true]]></script>'),'axelor-action-xml');
// Vérifier le routage Monarch en plus de la détection du langage par l’index.
const xmlGrammar=grammars['axelor-action-xml'].tokenizer;
for (const language of ['"js"',"'javascript'",'"JavaScript"']) {
  const opening='language = '+language;
  const xml='<script type="text" '+opening+'><![CDATA[const x = "ok";]]></script>';
  assert.equal(await classify(xml),'axelor-action-xml',language);
  const transition=(state,value)=>{
    const rule=xmlGrammar[state].find(([pattern])=>new RegExp('^(?:'+pattern.source+')','i').test(value));
    assert.ok(rule,state+' '+value);
    return rule[1];
  };
  const tag=transition('script',opening).switchTo.slice(1);
  const body=transition(tag,'>').switchTo.slice(1);
  const cdata=transition(body,'<![CDATA[');
  assert.equal(cdata.nextEmbedded,'javascript');
  assert.equal(transition(cdata.next.slice(1),']]>').nextEmbedded,'@pop');
  assert.equal(transition(body,'</script>').switchTo,'@root');
  await check(xml.replace('const x = "ok";','__repo__(Person).|'),'find',true,true);
  await check(xml+domain('self.team.|'),'teamName',true);
  await check(xml+'<script language="groovy"><![CDATA[__repo__(Person).|]]></script>','find',true);
}
assert.equal(await classify('<script language="other"><![CDATA[return true]]></script>'),'xml');
assert.equal(await classify('<script data-language="js"><![CDATA[return true]]></script>'),'xml');
assert.equal(await classify('<script language="js"/> <label><![CDATA[text]]></label>'),'xml');
const jq=grammars['axelor-jpql'];
assert.ok(jq && jq.ignoreCase);
for(const [sample,kind] of [['COALESCE(', 'type'],['EXISTS ', 'keyword'],[':_phaseName','variable'],["'a''b'",'string'],['>=','operator'],['-12','number']]){
  const rule=jq.tokenizer.root.find(([re])=>new RegExp('^(?:'+re.source+')','i').test(sample));
  assert.equal(rule?.[1],kind,sample);
}
out.range=order?.range;out.desc=code?.detail;out.calls=calls.map(c=>c.url.split('/').slice(-2).join('/'));
assert.deepEqual(fails,[]);
console.log(cases.length+' contrôles réussis avec des métadonnées simulées.');
})().catch(err=>{console.error(err);process.exitCode=1;});
