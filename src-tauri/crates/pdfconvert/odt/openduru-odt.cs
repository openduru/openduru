// ODT 한 개를 한컴 ODT 편집기로 PDF로 만드는 32비트 도우미. 앱이 부른다: openduru-odt.exe <문서.odt> <아직 없는.pdf>
//
// 한컴의 ODT 부품(ActiveX)이 32비트라서 64비트인 앱 안에서는 부를 수 없다. 따로 도니 부품이 멈추거나 쓰러져도 앱은 괜찮다.
// C#인 까닭: 같은 일을 러스트(ATL로 올리기)로 해 보니 찍는 중에 부품이 셋에 둘은 쓰러졌고, .NET의 AxHost에 올리면 늘 된다.
// .NET 4는 윈도우 10·11에 들어 있다. 만들기는 tools/odt/build.mjs
using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("OpenDuru ODT helper")]
[assembly: AssemblyProduct("OpenDuru")]

class Control : AxHost {
    public Control() : base("BD9C32E4-3155-4691-8972-097D53B10052") { }
}
/// 화면 밖에 두고, 쓰고 있는 창을 밀어내지 않는다
class Stage : Form {
    public Stage() {
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        FormBorderStyle = FormBorderStyle.None;
        SetBounds(-32000, -32000, 900, 900);
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { CreateParams p = base.CreateParams; p.ExStyle |= 0x08000080; return p; } } // 활성화 없음, 도구 창
}

static class Program {
    [DllImport("kernel32")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32")] static extern bool TerminateProcess(IntPtr p, uint code);

    static object Call(object o, string name, params object[] a) { return o.GetType().InvokeMember(name, BindingFlags.InvokeMethod, null, o, a); }

    /// 할 말을 남기고 바로 끝낸다. 부품이 뒤처리를 하다 쓰러지면 잘 만든 것도 오류로 보인다.
    /// 부품도 표준 출력에 글을 쓰므로 앞에 표를 붙인다(src/odt.rs의 MARK)
    static void Finish(string why) {
        if (why != null) using (Stream s = Console.OpenStandardOutput()) { byte[] b = new UTF8Encoding(false).GetBytes("\n[두루두루] " + why); s.Write(b, 0, b.Length); s.Flush(); }
        TerminateProcess(GetCurrentProcess(), why == null ? 0u : 1u);
    }

    static bool Whole(string pdf) {
        try {
            using (FileStream f = new FileStream(pdf, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) {
                byte[] b = new byte[1024];
                f.Seek(-Math.Min(1024, f.Length), SeekOrigin.End);
                return Encoding.ASCII.GetString(b, 0, f.Read(b, 0, b.Length)).Contains("%%EOF");
            }
        } catch (IOException) { return false; }
    }

    static string Print(string src, string pdf) {
        Stage form = new Stage();
        Control host = new Control { Dock = DockStyle.Fill };
        form.Controls.Add(host);
        IntPtr made = form.Handle;
        host.CreateControl();
        form.Show();
        Application.DoEvents();
        object c = host.GetOcx();
        Call(c, "SetMessageBoxMode", 0x20020); // 묻는 창을 띄우지 않고 '아니요'·'취소'로 답하게 한다
        if (!Convert.ToBoolean(Call(c, "Open", src, "ODF", ""))) return "한컴 ODT 편집기가 문서를 열지 못했습니다";
        object act = Call(c, "CreateAction", "PrintToPDFEx"), set = Call(act, "CreateSet");
        Call(act, "GetDefault", set);
        Call(set, "SetItem", "FileName", pdf);
        Call(set, "SetItem", "PrinterName", "Hancom PDF");
        Call(set, "SetItem", "PrintMethod", 0); // 모아 찍기 없이
        Call(act, "Execute", set);
        // 인쇄는 뒤에서 이어진다. 메시지를 돌려 주어야 끝난다. 쓰는 중에는 열지 않고 크기만 보다가 0.3초 그대로면 끝까지 쓰였는지 본다
        long size = 0;
        DateTime end = DateTime.UtcNow.AddSeconds(60), since = DateTime.UtcNow;
        for (; DateTime.UtcNow < end; Thread.Sleep(50)) {
            Application.DoEvents();
            FileInfo f = new FileInfo(pdf);
            long now = f.Exists ? f.Length : 0;
            if (now != size) { size = now; since = DateTime.UtcNow; }
            else if (size > 0 && (DateTime.UtcNow - since).TotalMilliseconds > 300) { if (Whole(pdf)) return null; since = DateTime.UtcNow; }
        }
        return "PDF가 생기지 않았습니다";
    }

    [STAThread]
    static void Main(string[] a) {
        // 암호를 묻는 창 따위에 막히면 아래로 돌아오지 못하므로 시계를 따로 둔다
        new Thread(() => { Thread.Sleep(120000); Finish("한컴 ODT 편집기가 답하지 않습니다"); }) { IsBackground = true }.Start();
        try { Finish(a.Length == 2 ? Print(Path.GetFullPath(a[0]), Path.GetFullPath(a[1])) : "문서와 PDF의 자리를 주십시오"); }
        catch (Exception e) { Finish((e.InnerException ?? e).Message); }
    }
}
