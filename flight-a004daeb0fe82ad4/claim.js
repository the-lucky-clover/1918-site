'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const form=$('claim-form'), status=$('status'), button=$('claim-button');
  const api=globalThis.FLIGHT_API;
  let campaign=null,pending=false;
  const say=(s)=>{status.textContent=s;};
  const messages={
    paused:'This invitation is not active yet.',
    unavailable:'The flight desk is temporarily unavailable. No new claim is confirmed. Try again later in this browser.',
    expired:'The giveaway has expired.',
    claims_closed:'The giveaway is closed to new claims and code recovery. Previously issued codes may still be redeemable until the stated deadline.',
    ineligible:'This invitation is not available in your current territory.',
    wrong_phrase:'That invitation phrase wasn’t accepted. Please check it and try again.',
    sold_out:'All 25 copies have been issued. If you already claimed in this browser, enter the phrase to recover your code before claims close.',
    rate_limited:'Too many attempts. Please wait before trying again.',
    network_limit:'A copy was recently claimed from this network. If you claimed it on this browser, use the same browser receipt to recover it.',
    invalid_request:'Please check the phrase, eligible region and holder terms, then try again.',
    forbidden:'This invitation must be opened from its original website.'
  };
  function formatDate(day){if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return '—';return new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}).format(new Date(day+'T12:00:00Z'))+' · 11:59 PM PT';}
  function formatRedeem(instant){
    if(typeof instant!=='string'||!Number.isFinite(Date.parse(instant)))return '—';
    return new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'}).format(new Date(instant));
  }
  async function call(path,body){
    const r=await fetch(api+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
    if(!r.headers.get('Content-Type')?.includes('application/json'))throw Error();
    return r.json();
  }
  // IndexedDB read-write transactions serialize receipt creation across tabs.
  // No code, phrase or personal information is stored in browser data.
  function receipt(){
    return new Promise((resolve,reject)=>{
      let rq;
      try{rq=indexedDB.open('1918-private-flight-a004daeb0-v1',1);}catch{return reject(Error());}
      rq.onupgradeneeded=()=>rq.result.createObjectStore('receipts');
      rq.onerror=()=>reject(Error());
      rq.onsuccess=()=>{
        const db=rq.result;
        try{
          const tx=db.transaction('receipts','readwrite'),store=tx.objectStore('receipts');
          let token;
          const get=store.get('campaign');
          get.onsuccess=()=>{
            token=get.result;
            if(typeof token!=='string'||! /^[a-f0-9]{64}$/.test(token)){
              token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
              store.put(token,'campaign');
            }
          };
          tx.oncomplete=()=>{db.close();resolve(token);};
          tx.onerror=tx.onabort=()=>{db.close();reject(Error());};
        }catch{db.close();reject(Error());}
      };
    });
  }
  function showStatus(data){
    campaign=data;
    if(!data||typeof data.state!=='string'){say(messages.unavailable);form.hidden=true;return;}
    if(Number.isInteger(data.remaining)&&data.remaining>=0&&data.remaining<=25)$('supply').textContent=data.remaining+' of 25 remaining';
    if(data.state!=='open'&&data.state!=='sold_out'){
      say((messages[data.state]||messages.unavailable)+(data.redeemByPT&&data.state==='claims_closed'?' Redeem by '+formatRedeem(data.redeemByUTC)+'.':''));
      form.hidden=true;return;
    }
    const t=data.territory;
    if(!t||!t.termsVersion||typeof t.terms!=='string'){say(messages.paused);form.hidden=true;return;}
    $('claim-by').textContent=formatDate(data.claimByPT);
    $('redeem-by').textContent=formatRedeem(data.redeemByUTC);
    $('territory').textContent='Eligible territory: '+t.name+'.';
    $('rating').textContent='Age/content rating: '+t.rating+'.';
    $('regional-terms').textContent=t.terms;
    say(data.state==='sold_out'?messages.sold_out:'Ready when you are. First-come, first-served; one code per browser receipt.');
    form.hidden=false;button.textContent=data.state==='sold_out'?'Recover my issued code':'Claim my copy →';
  }
  async function start(){try{
    if(typeof api!=='string'||!api){say(messages.paused);return;}
    const url=new URL(api);
    if(url.origin!==api||url.protocol!=='https:'||url.username||url.password){say(messages.paused);return;}
    showStatus(await call('/api/status'));
  }catch{say(messages.unavailable);}}
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(pending||!campaign?.territory||!$('accept').checked)return;
    pending=true;button.disabled=true;say('Checking your request…');
    let token;try{token=await receipt();}catch{say('Your browser cannot save a claim receipt. Enable this site’s storage before trying again. No code was issued.');button.disabled=false;pending=false;return;}
    try{
      const data=await call('/api/claim',{token,phrase:$('phrase').value,accepted:true,country:campaign.territory.country,termsVersion:campaign.territory.termsVersion});
      if(data.state==='claimed'){
        if(typeof data.code!=='string'||! /^[A-Z0-9]{8,64}$/.test(data.code)||data.redeemUrl!=='https://apps.apple.com/redeem/'||!data.territory?.terms)throw Error();
        $('issued-code').textContent=data.code;
        $('redeem').href=data.redeemUrl;
        $('issued-expiry').textContent='Redeem by '+formatRedeem(data.redeemByUTC)+'.';
        $('issued-terms').textContent='Eligible territory: '+data.territory.name+'\nAge/content rating: '+data.territory.rating+'\n\n'+data.territory.terms;
        if(Number.isInteger(data.remaining))$('supply').textContent=data.remaining+' of 25 remaining';
        $('phrase').value='';form.hidden=true;$('issued').hidden=false;say('Your code is assigned. Redeem through Apple to complete your download.');
        $('issued-title').setAttribute('tabindex','-1');$('issued-title').focus();
      }else{
        say(messages[data.state]||messages.unavailable);
        if(['paused','expired','claims_closed','ineligible'].includes(data.state))form.hidden=true;
        if(data.state==='sold_out')button.textContent='Recover my issued code';
      }
    }catch{say(messages.unavailable);}finally{pending=false;button.disabled=false;}
  });
  $('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('issued-code').textContent);say('Code copied.');}catch{const r=document.createRange();r.selectNodeContents($('issued-code'));getSelection().removeAllRanges();getSelection().addRange(r);say('Code selected. Copy it manually.');}});
  start();
})();
