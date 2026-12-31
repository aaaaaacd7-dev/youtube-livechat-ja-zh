using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
class Host {
 [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr p,string name);
 [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job,int kind,IntPtr data,uint length);
 [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);
 static IntPtr job;
 static Process server;
 static string url, key=Guid.NewGuid().ToString("N");
 static BinaryWriter output=new BinaryWriter(Console.OpenStandardOutput());
 static object gate=new object();
 public class Input {public int id; public string text;}
 public class Message {public string content;}
 public class Choice {public Message message;}
 public class Reply {public Choice[] choices;}
 static void Send(object obj){
  byte[] bytes=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(obj));
  lock(gate){output.Write(bytes.Length);output.Write(bytes);output.Flush();}
 }
 static string Call(string body){
  var req=(HttpWebRequest)WebRequest.Create(url+(body==null?"/health":"/v1/chat/completions"));
  req.ReadWriteTimeout=12000;req.Proxy=null; req.AllowAutoRedirect=false; req.Timeout=body==null?1000:12000;
  req.Headers["Authorization"]="Bearer "+key;
  if(body!=null){
   req.Method="POST";req.ContentType="application/json";
   byte[] b=Encoding.UTF8.GetBytes(body);req.ContentLength=b.Length;
   using(var s=req.GetRequestStream())s.Write(b,0,b.Length);
  }
  using(var r=req.GetResponse())using(var sr=new StreamReader(r.GetResponseStream()))return sr.ReadToEnd();
 }
 static string Start(bool cpu){
  job=CreateJobObject(IntPtr.Zero,null);
  var buf=Marshal.AllocHGlobal(144);
  for(int i=0;i<144;i+=4)Marshal.WriteInt32(buf,i,0);
  Marshal.WriteInt32(buf,16,0x2000);
  bool ok=SetInformationJobObject(job,9,buf,144);
  Marshal.FreeHGlobal(buf);if(!ok)throw new Exception();
  var l=new TcpListener(IPAddress.Loopback,0);l.Start();int port=((IPEndPoint)l.LocalEndpoint).Port;l.Stop();
  url="http://127.0.0.1:"+port;
  var dir=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"engine");
  string device=cpu ? "-ngl 0 -dev none" : "-dev Vulkan0 -ngl 99";
  var info=new ProcessStartInfo(Path.Combine(dir,"llama-server.exe"),"-m mt.gguf --host 127.0.0.1 --port "+port+" --offline --no-webui --log-disable "+device+" -np 4 -c 4096 -t 3 --poll 0 --no-warmup");
  info.WorkingDirectory=dir;info.UseShellExecute=false;info.CreateNoWindow=true;
  info.EnvironmentVariables["LLAMA_API_KEY"]=key;
  info.EnvironmentVariables["LLAMA_ARG_API_KEY"]=key;
  info.RedirectStandardOutput=true;info.RedirectStandardInput=true;info.RedirectStandardError=true;
  server=Process.Start(info);
  if(!AssignProcessToJobObject(job,server.Handle))throw new Exception();
  server.EnableRaisingEvents=true;
  server.BeginOutputReadLine();server.BeginErrorReadLine();
  for(int i=0;i<250 && !server.HasExited;i++){
   try{Call(null);if(!server.HasExited)return cpu?"CPU":"Vulkan0";}catch(WebException ex){if(ex.Response!=null)ex.Response.Close();Thread.Sleep(100);}
  }
  throw new Exception();
 }
 static void Translate(object state){
  var a=(Input)state;
  try{
   var js=new JavaScriptSerializer();
   string prompt="将以下文本翻译为中文，注意只需要输出翻译后的结果，不要额外解释：\n\n"+a.text;
   string body=js.Serialize(new {messages=new[]{new {role="user",content=prompt}},temperature=0,max_tokens=Math.Min(120,16+a.text.Length*2),cache_prompt=true});
   var reply=js.Deserialize<Reply>(Call(body));
   Send(new {id=a.id,result=reply.choices[0].message.content.Trim()});
  }catch{Send(new {id=a.id,error=true});}
 }
 static int Main(){
  try{
   ServicePointManager.Expect100Continue=false;ServicePointManager.DefaultConnectionLimit=6;
   var reader=new BinaryReader(Console.OpenStandardInput());
   string device;
   try{device=Start(File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"cpu.flag")));}
   catch{
    if(server!=null && !server.HasExited){server.Kill();server.WaitForExit(3000);}
    device=Start(true);
   }
   server.Exited+=delegate{Environment.Exit(2);};
   if(server.HasExited)return 2;
   Send(new {ready=true,device=device});
   while(true){
    int n=reader.ReadInt32();if(n<=0||n>4096)break;
    var a=new JavaScriptSerializer().Deserialize<Input>(Encoding.UTF8.GetString(reader.ReadBytes(n)));
    if(a.text!=null && a.text.Length<=240)ThreadPool.QueueUserWorkItem(Translate,a);
   }
  }catch(EndOfStreamException){}catch{try{Send(new {fatal=true});}catch{}return 1;}
  finally{if(server!=null && !server.HasExited){server.EnableRaisingEvents=false;server.Kill();}}
  return 0;
 }
}

