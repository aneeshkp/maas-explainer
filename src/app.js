const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
let codeN=0;
function code(title,y){const id='code'+(++codeN);return '<div class="codehead"><span>'+esc(title)+'</span><button class="copy" type="button" data-copy="'+id+'">Copy</button></div><pre id="'+id+'">'+esc(y)+'</pre>';}
document.addEventListener('click',e=>{const b=e.target.closest('button.copy[data-copy]');if(!b)return;const pre=$(b.dataset.copy);if(!pre)return;
 const done=()=>{b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1400);};
 if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(pre.textContent).then(done,()=>{});});
function tabs(box,items,label,render){box.innerHTML='';const bs=items.map((it,i)=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','tab');b.id=box.id+'-'+i;
 b.innerHTML=label(it,i);b.addEventListener('click',()=>pick(i));box.appendChild(b);return b;});
 function pick(i){bs.forEach((b,j)=>b.setAttribute('aria-selected',j===i?'true':'false'));render(items[i],i);}
 pick(0);return pick;}
function rows(tb,heads,data){tb.innerHTML=data.map(r=>'<tr>'+r.map((c,i)=>'<td data-l="'+heads[i]+'">'+c+'</td>').join('')+'</tr>').join('');}
function cards(box,data,cls){box.innerHTML=data.map(([h,p])=>'<div class="card'+(cls?' '+cls:'')+'"><h3>'+h+'</h3><p>'+p+'</p></div>').join('');}
function seg(g,cb){const bs=[...g.querySelectorAll('button')];bs.forEach(b=>b.addEventListener('click',()=>{bs.forEach(x=>x.setAttribute('aria-checked',x===b?'true':'false'));cb(b);}));}

/* theme */
(()=>{const b=$('theme'),r=document.documentElement;const set=t=>{r.dataset.theme=t;b.textContent=t==='dark'?'Light':'Dark';};
 b.addEventListener('click',()=>set(r.dataset.theme==='dark'?'light':'dark'));set(r.dataset.theme||'dark');})();

/* pieces */
cards($('piecegrid'),PIECES);
rows($('vertab').tBodies[0],['Version','What it means'],VERSIONS);

/* request walkthrough */
let FLOW='infer',rcur=0;
function drawR(){const st=FLOWS[FLOW][rcur];const on=new Set(st.on),ln=new Set(st.ln);let h='';
 h+='<rect class="gwbox" x="118" y="118" width="534" height="118" rx="16"/><text class="ts" x="132" y="137">Gateway (Envoy), one filter chain</text>';
 Object.entries(RE).forEach(([k,d])=>{const opt=k==='s_rt-api'||k==='bproc-client'||k==='bapi-bproc'||k==='s_rt-bapi';
  if(k==='s_rt-api'&&!ln.has(k))return;if(opt&&k!=='s_rt-api'&&FLOW!=='batch')return;
  h+='<path class="ln'+(ln.has(k)?' on':'')+'" d="'+d+'"/>';});
 Object.entries(RN).forEach(([k,n])=>{const [x,y,w,hh,lab,sub,kind]=n;if((kind==='bg')&&FLOW!=='batch')return;
  const hot=on.has(k);h+='<rect class="nd '+kind+(hot?' on':'')+'" x="'+x+'" y="'+y+'" width="'+w+'" height="'+hh+'" rx="11"/>'+
  '<text class="nt'+(hot?' on':'')+'" x="'+(x+w/2)+'" y="'+(y+(sub?hh/2-2:hh/2+5))+'" text-anchor="middle">'+lab+'</text>'+(sub?'<text class="ts'+(hot?' on':'')+'" x="'+(x+w/2)+'" y="'+(y+hh/2+15)+'" text-anchor="middle">'+sub+'</text>':'');});
 $('rsvg').innerHTML=h;
 $('rd').innerHTML='<div><span class="tag">step '+(rcur+1)+' of '+FLOWS[FLOW].length+'</span><h3 style="margin-top:8px">'+st.t+'</h3>'+st.txt+'</div><div>'+(st.extra?code(st.extra[0],st.extra[1]):'')+code(st.c[0],st.c[1])+'</div>';
 [...$('rsteps').children].forEach((b,i)=>b.setAttribute('aria-selected',i===rcur?'true':'false'));
 $('rd').setAttribute('aria-labelledby','rsteps-'+rcur);
 $('rprev').disabled=rcur===0;$('rnext').disabled=rcur===FLOWS[FLOW].length-1;}
function buildSteps(){const box=$('rsteps');box.innerHTML='';FLOWS[FLOW].forEach((st,i)=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','tab');b.id='rsteps-'+i;
  b.textContent=String(i+1);b.title=st.t;b.setAttribute('aria-label',st.t);b.addEventListener('click',()=>{rcur=i;drawR();});box.appendChild(b);});}
seg($('flowsel'),b=>{FLOW=b.dataset.f;rcur=0;buildSteps();drawR();});
$('rprev').addEventListener('click',()=>{if(rcur>0){rcur--;drawR();}});
$('rnext').addEventListener('click',()=>{if(rcur<FLOWS[FLOW].length-1){rcur++;drawR();}});
buildSteps();drawR();

/* api keys */
const B62='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
function base62(bytes){let n=0n;for(const b of bytes)n=(n<<8n)|BigInt(b);if(n===0n)return '0';let s='';while(n>0n){s=B62[Number(n%62n)]+s;n/=62n;}return s;}
async function sha256hex(str){if(!(window.crypto&&crypto.subtle))return null;const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('');}
function rnd(n){const a=new Uint8Array(n);crypto.getRandomValues(a);return a;}
async function newKey(){const id=base62(rnd(12)),sec=base62(rnd(32));const key='sk-oai-'+id+'_'+sec;const h=await sha256hex(id+'\0'+sec);
 $('kshow').innerHTML='<span class="kp">sk-oai-</span><span class="ki">'+id+'</span><span class="kp">_</span><span class="ks">'+sec+'</span>';
 rows($('ktab').tBodies[0],['Part','Value','Where it goes'],[
  ['Prefix','<code>sk-oai-</code>','Lets Authorino pick the API-key method with one regular expression.'],
  ['Key ID','<code class="ki">'+id+'</code>','Inside the key. Also the salt for the hash. The first 12 characters show in lists.'],
  ['Secret','<code class="ks">'+sec+'</code>','Inside the key only. Never stored, never logged.'],
  ['key_hash','<code>'+(h||'(needs a secure context)')+'</code>','The only thing saved in PostgreSQL, next to the tenant.'],
  ['Display prefix','<code>sk-oai-'+id.slice(0,12)+'...</code>','Returned by list calls so people can tell keys apart.']]);
 return key;}
$('kgen').addEventListener('click',newKey);
$('kcode').innerHTML=code('maas-api key generation',KEYGEN);
$('kpath').innerHTML=KPATH.map(([b,s])=>'<div><b>'+b+'</b><span>'+s+'</span></div>').join('');
newKey();

/* token limits */
(()=>{let used=0,size=120,n=0;const log=$('llog');
 const lim=()=>Math.max(1,parseInt($('llim').value,10)||1000);
 function draw(){const L=lim();$('lbar').style.width=Math.min(100,used/L*100)+'%';$('lbar').className=used>=L?'over':'';$('lcap').textContent=used+' of '+L+' tokens used in this '+($('lwin').value||'1m')+' window';}
 function add(t,cls){const li=document.createElement('li');li.className=cls;li.innerHTML=t;log.prepend(li);while(log.children.length>6)log.lastChild.remove();}
 $('lsend').addEventListener('click',()=>{n++;const L=lim();
  if(used>=L){add('<b>#'+n+'</b> <code>429 Too Many Requests</code>: counter is at '+used+', limit '+L+'. Refused before the model.','no');draw();return;}
  const t=Math.max(5,Math.round(size*(0.6+Math.random()*0.8)));const before=used;used+=t;
  add('<b>#'+n+'</b> <code>200</code>: let in at '+before+', reply had <code>total_tokens: '+t+'</code>, counter now '+used+(used>L?' (past the limit)':''),used>L?'warn':'ok');draw();});
 $('lreset').addEventListener('click',()=>{used=0;n=0;log.innerHTML='';draw();});
 seg($('lsize'),b=>{size=+b.dataset.n;});
 async function yaml(){const L=lim(),w=($('lwin').value||'1m').trim();const sub=$('lsub').value.trim()||'sub';const m=($('lmod').value.trim()||'llm/model').split('/');
  const mns=m.length>1?m[0]:'llm',mn=m.length>1?m.slice(1).join('/'):m[0];
  const h=await sha256hex('models-as-a-service/'+sub+'@'+mns+'/'+mn);const id=h?h.slice(0,16):'<16 hex>';
  $('lyaml').innerHTML=code('The limit maas-controller writes for this subscription',TRLP_SNIP.replace('<model route>','<'+mn+' route>').replace(/1000/g,L).replace(/1m/g,w).replace('<16 hex>',id))+code('From this subscription',SUBSCRIPTION.replace(/premium-simulator-subscription/,sub).replace(/premium-simulated-simulated-premium/,mn).replace(/namespace: llm/,'namespace: '+mns).replace(/limit: 1000/,'limit: '+L).replace(/window: 1m/,'window: '+w));
  draw();}
 ['llim','lwin','lsub','lmod'].forEach(i=>$(i).addEventListener('input',yaml));
 yaml();})();

/* tls */
(()=>{const N={client:[10,98,110,54,'Client'],gw:[170,98,130,54,'Gateway'],authz:[380,10,130,50,'Authorino'],api:[590,10,130,50,'maas-api'],pg:[770,98,120,54,'PostgreSQL'],
  px:[380,100,130,50,'Praxis'],model:[590,100,130,50,'Model servers'],lim:[380,190,130,50,'Limitador'],ext:[590,190,130,50,'ExternalModel']};
 const E=[['client','gw','TLS','t'],['gw','authz','TLS','t'],['authz','api','TLS','t'],['api','pg','sslmode','p'],['gw','px','TLS','t'],['gw','model','TLS','t'],['gw','lim','not MaaS','n'],['gw','ext','TLS','t']];
 const c=k=>{const n=N[k];return [n[0]+n[2]/2,n[1]+n[3]/2];};let h='';
 E.forEach(([a,b,l,k])=>{const [x1,y1]=c(a),[x2,y2]=c(b);h+='<path class="tl '+k+'" d="M'+x1+' '+y1+' L'+x2+' '+y2+'"/>';});
 E.forEach(([a,b,l,k])=>{const [x1,y1]=c(a),[x2,y2]=c(b);const mx=(x1+x2)/2,my=(y1+y2)/2;const w=l.length*7+16;h+='<rect class="tp '+k+'" x="'+(mx-w/2)+'" y="'+(my-11)+'" width="'+w+'" height="22" rx="11"/><text class="tpt '+k+'" x="'+mx+'" y="'+(my+4)+'" text-anchor="middle">'+l+'</text>';});
 Object.values(N).forEach(([x,y,w,hh,l])=>{h+='<rect class="nd2" x="'+x+'" y="'+y+'" width="'+w+'" height="'+hh+'" rx="11"/><text class="nt2" x="'+(x+w/2)+'" y="'+(y+hh/2+5)+'" text-anchor="middle">'+l+'</text>';});
 h+='<text class="ts" x="10" y="240">TLS = server certificate checked against the service CA; no client certificate anywhere</text>';
 $('tsvg').innerHTML=h;})();
rows($('tlstab').tBodies[0],['Hop','How','Who proves what'],TLS);
cards($('mtlsgrid'),MTLS);

/* postgres */
$('pgfull').innerHTML=code('The table today',PG_FULL);
tabs($('migtabs'),MIGS,m=>m[0],m=>{$('migd').innerHTML=code(m[0]+' '+m[1],m[2]);});
rows($('idxtab').tBodies[0],['Index','Columns','What uses it'],IDX.map(r=>['<code>'+r[0]+'</code>','<code>'+esc(r[1])+'</code>',r[2]]));
$('pgval').innerHTML=code('The query behind every key check',VALIDATE_SQL);

/* tenants */
(()=>{let h='';const col=(x,t,gw,api,px,ap)=>{h+='<text class="th" x="'+x+'" y="24">Tenant: '+t+'</text>';
  [[x,40,gw[0],gw[1]],[x+200,40,api[0],api[1]],[x,104,px[0],px[1]],[x+200,104,ap[0],ap[1]]].forEach(([bx,by,a,b])=>{h+='<rect class="nd2" x="'+bx+'" y="'+by+'" width="190" height="54" rx="11"/><text class="nt2" x="'+(bx+95)+'" y="'+(by+24)+'" text-anchor="middle">'+a+'</text><text class="ts" x="'+(bx+95)+'" y="'+(by+42)+'" text-anchor="middle">'+b+'</text>';});};
 h+='<path class="tl t" d="M315 94 V104"/><path class="tl t" d="M765 94 V104"/>';
 h+='<path class="sh" d="M315 158 C315 190 450 190 450 210"/><path class="sh" d="M765 158 C765 190 450 190 450 210"/>';
 h+='<path class="sh" d="M115 158 V210"/><path class="sh" d="M565 158 C565 190 145 190 145 210"/>';
 h+='<path class="sh" d="M115 94 C80 180 755 150 755 210"/><path class="sh" d="M565 94 C600 150 755 170 755 210"/>';
 col(20,'models-as-a-service',['Gateway','maas-default-gateway'],['maas-api','TENANT_NAME=models-as-a-service'],['Praxis pre + post','payload-processing'],['AuthPolicy','maas-gateway-auth']);
 col(470,'research',['Gateway','research'],['maas-api-research','TENANT_NAME=research'],['Praxis pre + post','payload-processing-research'],['AuthPolicy','research-maas-auth']);
 [[20,'Kuadrant','one Authorino, one Limitador'],[325,'PostgreSQL','one api_keys table, tenant column'],[630,'Model servers','fairness ID = tenant name']].forEach(([x,a,b])=>{h+='<rect class="nd2 shr" x="'+x+'" y="210" width="250" height="58" rx="11"/><text class="nt2" x="'+(x+125)+'" y="235" text-anchor="middle">'+a+'</text><text class="ts" x="'+(x+125)+'" y="254" text-anchor="middle">'+b+'</text>';});
 h+='<text class="ts" x="20" y="300">Shared. Each maas-api reads only rows where tenant matches its TENANT_NAME.</text>';
 h+='<text class="ts" x="20" y="320">The AITenant name is capped at 41 characters so derived names fit.</text>';
 $('tnsvg').innerHTML=h;})();
rows($('tntab').tBodies[0],['Piece','Per tenant','Shared'],TENANT_TAB);
tabs($('tnytabs'),[['AITenant',AITENANT],['MaasTenantConfig',TENANTCFG],['MaaSSubscription',SUBSCRIPTION]],t=>t[0],t=>{$('tnyd').innerHTML=code(t[0],t[1]);});

/* praxis */
$('fchain').innerHTML=FCHAIN.map(([a,b])=>'<div>'+esc(a)+'<small>'+esc(b)+'</small></div>').join('');
cards($('pxcards'),PXCARDS);
tabs($('pxtabs'),[['pre-extproc.yaml',PRE_CHAIN],['extproc.yaml',POST_CHAIN],['server block',PX_SERVER],['EnvoyFilter',PX_ENVOY],['back to IPP',PX_IPP]],t=>t[0],t=>{$('pxd').innerHTML=code(t[0],t[1]);});

/* batch */
rows($('maptab').tBodies[0],['Batch Gateway','MaaS','How they connect'],MAP);
$('bcode1').innerHTML=code('MaaS: batch creation limit',BATCH_RLP);
$('bcode2').innerHTML=code('Batch Gateway: who the caller is',BATCH_API)+code('Batch Gateway: each line it sends',BATCH_PROC);
cards($('bcards'),BCARDS);
cards($('opengrid'),OPEN,'oq');
cards($('srcgrid'),SOURCES);
