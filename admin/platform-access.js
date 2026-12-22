/* Explicit platform authorization. The legacy master role is not sufficient. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.ADPELPlatformAccess=factory();
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  async function verifiedUser(client){
    try{
      const r=await client.auth.getUser();
      return !r?.error&&typeof r?.data?.user?.id==='string'?r.data.user.id:null;
    }catch{return null;}
  }
  async function allowed(client,expected){
    if(!expected)return false;
    try{
      if(await verifiedUser(client)!==expected)return false;
      const r=await client.rpc('is_platform_admin',{});
      return r?.error==null&&r?.data===true&&await verifiedUser(client)===expected;
    }catch{return false;}
  }
  function mount(client,expected,button,navigate,host=window){
    let epoch=0,disposed=false;
    function hide(){button.hidden=true;button.disabled=true;}
    function invalidate(){++epoch;hide();}
    async function refresh(){
      invalidate();const t=epoch;
      if(disposed||!await allowed(client,expected)||t!==epoch||disposed)return false;
      button.hidden=false;button.disabled=false;return true;
    }
    async function activate(){
      if(disposed||button.hidden||button.disabled)return;
      const t=++epoch;button.disabled=true;
      if(await allowed(client,expected)&&t===epoch&&!disposed){hide();navigate();}
      else if(t===epoch)hide();
    }
    hide();
    button.addEventListener('click',activate);
    const {data}=client.auth.onAuthStateChange((_event,session)=>{
      invalidate();
      // Never issue SDK requests from inside the synchronous Auth callback.
      if(session?.user?.id===expected)host.setTimeout(()=>{if(!disposed)void refresh();},0);
    });
    const recheck=()=>{if(!disposed)void refresh();};
    host.addEventListener('focus',recheck);
    host.addEventListener('pageshow',recheck);
    void refresh();
    return Object.freeze({refresh,dispose(){
      disposed=true;invalidate();data?.subscription?.unsubscribe();
      button.removeEventListener('click',activate);
      host.removeEventListener('focus',recheck);host.removeEventListener('pageshow',recheck);
    }});
  }
  return Object.freeze({verifiedUser,allowed,mount});
});
