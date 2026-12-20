const {execFile}=require('node:child_process')
const {createHash}=require('node:crypto')
const path=require('node:path')

// Fixed script. Only the private stdin pipe receives the request and secret.
const script=`
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Vault {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct Credential {
    public uint Flags, Type;
    public string TargetName, Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public int Size;
    public IntPtr Blob;
    public uint Persist, Count;
    public IntPtr Attributes;
    public string Alias, UserName;
  }
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern bool CredReadW(string target, uint type, uint flags, out IntPtr ptr);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern bool CredWriteW(ref Credential c,uint flags);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern bool CredDeleteW(string target,uint type,uint flags);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr ptr);
  public static string Run(string action,string target,string key) {
    if(action=="write"){
      var c=new Credential{Type=1, TargetName=target, Persist=2, UserName="ThreadMind",
        Size=key.Length*2, Blob=Marshal.StringToCoTaskMemUni(key)};
      try { if(CredWriteW(ref c,0)) return "OK"; }
      finally { Marshal.ZeroFreeCoTaskMemUnicode(c.Blob); }
    } else if(action=="delete"){
      if(CredDeleteW(target,1,0)||Marshal.GetLastWin32Error()==1168) return "OK";
    } else {
      IntPtr ptr;
      if(CredReadW(target,1,0,out ptr)){
        try {
          var c=(Credential)Marshal.PtrToStructure(ptr,typeof(Credential));
          return action=="read" ? Marshal.PtrToStringUni(c.Blob,c.Size/2) : "OK";
        } finally { CredFree(ptr); }
      }
      if(Marshal.GetLastWin32Error()==1168) return "";
    }
    throw new Exception("Credential Manager unavailable");
  }
}
'@
$r=[Console]::ReadLine() | ConvertFrom-Json
[Console]::Write([Vault]::Run($r.action,$r.target,$r.key))
`
module.exports=function credentialStore(gateway,testing=false){
  const prefix=testing?'ThreadMind-Test-'+process.pid:'ThreadMind'
  return async function credentials(action,config){
    const url=config.useCustom?config.baseUrl:gateway
    if(config.ollama||(!config.useCustom&&!config.manualOpenCSG)||typeof url!=='string'||
      !/^https:\/\//i.test(url)||new URL(url).username||new URL(url).password)throw Error('Invalid endpoint')
    const id=(config.useCustom?'custom:'+String(config.provider||'custom')+':':'OpenCSG:')+url.trim().replace(/\/+$/,'')
    const target=prefix+'/'+new URL(url).hostname+'/'+createHash('sha256').update(id).digest('hex')
    const key=action==='write'?config.apiKey:''
    if(action==='write'&&(!key||typeof key!=='string'||!/^[!-~]{1,1280}$/.test(key)))throw Error('Invalid key')
    return new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('Windows 凭据管理器操作失败'))
      const exe=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
      const child=execFile(exe,['-NoProfile','-NonInteractive','-Command',script],
        {windowsHide:true,timeout:12000},(err,out)=>err?fail():resolve(out))
      child.stdin.on('error',fail)
      child.stdin.end(JSON.stringify({action,target,key})+'\n')
    })
  }
}
