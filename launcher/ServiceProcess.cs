using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

internal enum ServicePhase { Starting, Building, Ready }

// The window is the only owner of this non-inheritable job handle. Windows
// terminates the service and any build workers when the last handle closes.
internal sealed class ServiceProcess : IDisposable
{
    internal const string Address = "http://127.0.0.1:3178/";
    private readonly SafeFileHandle job;
    private readonly Process node;
    private volatile ServicePhase phase;
    internal ServicePhase Phase { get { return phase; } }
    internal bool StoppedCleanly { get; private set; }
    internal bool HasExited { get { return node.HasExited; } }

    internal ServiceProcess(bool test)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        if (!File.Exists(Path.Combine(root, @"launcher\service.cjs")))
            throw new Exception("请将 Turnlog.exe 保留在完整的 Turnlog 项目目录中。");

        var info = new ProcessStartInfo(FindNode(), @"launcher\service.cjs --managed" + (test ? " --self-test" : "")) {
            WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true
        };
        job = CreateJobObject(IntPtr.Zero, null);
        try
        {
            const int extendedLimitInformation = 9;
            const uint killOnJobClose = 0x2000;
            var limits = new ExtendedLimits { LimitFlags = killOnJobClose };
            if (job.IsInvalid || !SetInformationJobObject(job, extendedLimitInformation, ref limits, Marshal.SizeOf(limits)))
                throw new Win32Exception(Marshal.GetLastWin32Error());

            node = Process.Start(info);
            if (!AssignProcessToJobObject(job, node.Handle))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            node.OutputDataReceived += delegate(object sender, DataReceivedEventArgs line) {
                if (line.Data == "TURNLOG_BUILDING") phase = ServicePhase.Building;
                if (line.Data == "TURNLOG_STARTING") phase = ServicePhase.Starting;
                if (line.Data == "TURNLOG_READY " + Address ||
                    (test && line.Data != null && line.Data.StartsWith("TURNLOG_READY http://127.0.0.1:")))
                    phase = ServicePhase.Ready;
            };
            node.BeginOutputReadLine();
            node.StandardInput.WriteLine("start");
            node.StandardInput.Flush();
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    private static string FindNode()
    {
        foreach (string dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            string folder = dir.Trim().Trim('"');
            if (!Path.IsPathRooted(folder)) continue;
            string file = Path.Combine(folder, "node.exe");
            if (File.Exists(file)) return file;
        }
        throw new Exception("未找到 Node.js。请安装 Node.js 24 LTS 并将它加入 PATH。");
    }

    internal string Failure()
    {
        switch (node.ExitCode)
        {
            case 2: return "Node.js 版本不受支持，请安装 Node.js 24 LTS。";
            case 3: return "缺少项目依赖，请在 Turnlog 目录运行 npm ci 后重试。";
            case 4: return "首次构建失败，请在 Turnlog 目录运行 npm run build 查看原因。";
            case 5: return "端口 3178 已被占用。请释放该端口后重新启动服务。";
            default: return "服务意外退出。请重试，或在项目目录运行 npm run build。";
        }
    }

    public void Dispose()
    {
        if (job.IsClosed) return;
        try
        {
            if (node != null && !node.HasExited) {
                node.StandardInput.Close();
                if (Phase == ServicePhase.Ready)
                    StoppedCleanly = node.WaitForExit(1500) && node.ExitCode == 0;
            }
        }
        catch (IOException) { /* The child already closed its pipe. */ }
        finally
        {
            job.Dispose();
            if (node != null) {
                node.WaitForExit(1000);
                node.Dispose();
            }
        }
    }

    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, including the IO_COUNTERS block.
    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimits
    {
        public long ProcessTime, JobTime;
        public uint LimitFlags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
        public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(SafeFileHandle job, int type, ref ExtendedLimits limits, int length);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(SafeFileHandle job, IntPtr process);
}
