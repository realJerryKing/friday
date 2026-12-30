// Friday: one process-tree loopback, optionally a separate default microphone.
// No files or network. A fresh process is required after stop or device loss.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

[assembly: DefaultDllImportSearchPaths(DllImportSearchPath.System32)]

static class Capture
{
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern SafeWaitHandle OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32.dll")]
    static extern bool GetProcessTimes(SafeWaitHandle process, out long created, out long exited,
                                       out long kernel, out long user);

    static readonly ManualResetEvent Stop = new ManualResetEvent(false);

    static void WatchInput()
    {
        try
        {
            string line;
            while ((line = Console.ReadLine()) != null && line != "stop") { }
        }
        catch (System.IO.IOException) { }
        finally { Stop.Set(); } // includes parent death (closed stdin pipe)
    }

    static int Main(string[] args)
    {
        int pid;
        long started;
        if (args.Length < 4 || args.Length > 6 || args[0] != "--pid" || args[2] != "--started" ||
            !int.TryParse(args[1], NumberStyles.None, CultureInfo.InvariantCulture, out pid) || pid <= 0 ||
            !long.TryParse(args[3], NumberStyles.None, CultureInfo.InvariantCulture, out started) || started <= 0 ||
            (args.Length >= 5 && args[4] != "--mic") || (args.Length == 6 && args[5] != "--podcast"))
        {
            Console.Error.WriteLine("Usage: Capture.exe --pid PID --started UTC_FILETIME [--mic [--podcast]]");
            return 2;
        }

        // Keep a handle to this exact instance, never look it up by PID again.
        using (var target = new ManualResetEvent(false))
        {
            target.SafeWaitHandle = OpenProcess(0x100000 | 0x1000, false, pid); // SYNCHRONIZE | QUERY_LIMITED_INFORMATION
            long created, exited, kernel, user;
            if (target.SafeWaitHandle.IsInvalid ||
                !GetProcessTimes(target.SafeWaitHandle, out created, out exited, out kernel, out user) ||
                created != started || target.WaitOne(0))
            {
                Console.Error.WriteLine("Target process missing, inaccessible or changed.");
                return 3;
            }
            new Thread(WatchInput) { IsBackground = true }.Start();
            bool failed = false;
            var worker = new Thread(() =>
            {
                try { Run(pid, args.Length >= 5, args.Length == 6, target); }
                catch (Exception e)
                {
                    failed = true;
                    Console.Error.WriteLine("Audio capture failed (0x{0:X8}).", e.HResult);
                    Stop.Set();
                }
            }) { IsBackground = true };
            worker.SetApartmentState(ApartmentState.MTA);
            worker.Start();
            // Watch independently of activation and potentially blocked stdout.
            int signaled = WaitHandle.WaitAny(new WaitHandle[] { target, Stop });
            Stop.Set();
            if (signaled == 0) Console.Error.WriteLine("Target process exited.");
            if (!worker.Join(500)) Environment.Exit(4);
            return signaled == 0 ? 3 : (failed ? 4 : 0);
        }
    }

    static void Run(int pid, bool microphone, bool podcast, WaitHandle target)
    {
        if (Stop.WaitOne(0) || target.WaitOne(0)) return;
        using (var remote = new Track("remote", Activation.Loopback(pid), podcast))
        using (var mic = microphone && !Stop.WaitOne(0) ? new Track("mic", Activation.Microphone(), podcast) : null)
        {
            if (Stop.WaitOne(0) || target.WaitOne(0)) return;
            var events = new List<WaitHandle> { Stop, remote.Ready };
            if (mic != null) events.Add(mic.Ready);
            var waits = events.ToArray();
            long origin = Now();
            remote.Start();
            if (mic != null) mic.Start();
            long next = 0;
            while (WaitHandle.WaitAny(waits, 20) != 0 && !target.WaitOne(0))
            {
                remote.Drain(origin, next);
                if (mic != null) mic.Drain(origin, next);
                // Allow 60 ms for packet delivery before closing a frame. No
                // packets (e.g. a silent process) still advances both streams.
                long due = (Now() - origin) / 200000 - 3;
                if (due - next > 100) throw new TimeoutException();
                while (next < due && !Stop.WaitOne(0) && !target.WaitOne(0))
                {
                    Console.WriteLine(remote.Timeline.Read(next));
                    if (mic != null) Console.WriteLine(mic.Timeline.Read(next));
                    next++;
                }
            }
        }
    }

    // Both GetBuffer timestamps and this clock are QPC in 100 ns units.
    internal static long Now() { return (long)(Stopwatch.GetTimestamp() * (1e7 / Stopwatch.Frequency)); }
}

sealed class Track : IDisposable
{
    const uint Loopback = 0x20000, EventCallback = 0x40000, AutoConvertPcm = 0x80000000, SrcQuality = 0x08000000;
    internal readonly PcmTimeline Timeline;
    readonly IAudioClient audio;
    readonly IAudioCaptureClient packets;
    internal readonly AutoResetEvent Ready = new AutoResetEvent(false);
    bool started;

    internal Track(string name, IAudioClient client, bool podcast)
    {
        Timeline = new PcmTimeline(name, podcast);
        audio = client;
        // WASAPI supplies the channel matrix and sample-rate converter. Never
        // substitute a render endpoint if the process virtual device fails.
        var format = Timeline.Format;
        uint flags = EventCallback | AutoConvertPcm | SrcQuality;
        if (name == "remote") flags |= Loopback;
        audio.Initialize(0, flags, 0, 0, ref format, IntPtr.Zero);
        Guid iid = typeof(IAudioCaptureClient).GUID;
        audio.GetService(ref iid, out packets);
        audio.SetEventHandle(Ready.SafeWaitHandle.DangerousGetHandle());
    }

    internal void Start() { audio.Start(); started = true; }

    internal void Drain(long origin, long next)
    {
        int count;
        while (true)
        {
            packets.GetNextPacketSize(out count);
            if (count == 0) return;
            IntPtr data;
            long position, qpc;
            int flags;
            packets.GetBuffer(out data, out count, out flags, out position, out qpc);
            if (count == 0) return;
            try { Timeline.Place(data, count, flags, qpc, origin, Capture.Now(), next); }
            finally { packets.ReleaseBuffer(count); }
        }
    }

    public void Dispose()
    {
        try { if (started) audio.Stop(); }
        finally
        {
            Marshal.ReleaseComObject(packets);
            Marshal.ReleaseComObject(audio);
            Ready.Dispose();
        }
    }
}

sealed class PcmTimeline
{
    readonly int Samples, width;
    readonly byte[] Silence;
    internal readonly WaveFormat Format;
    readonly Dictionary<long, byte[]> frames = new Dictionary<long, byte[]>();
    readonly string channel;
    long end = -1;

    internal PcmTimeline(string name, bool podcast)
    {
        channel = name;
        Samples = podcast ? 960 : 320;
        width = podcast ? 3 : 2;
        Silence = new byte[Samples * width];
        Format = new WaveFormat { Tag = 1, Channels = 1, Rate = Samples * 50,
            BytesPerSecond = Samples * 50 * width, Align = (ushort)width, Bits = (ushort)(width * 8) };
    }

    internal void Place(IntPtr data, int count, int flags, long qpc, long origin, long now, long next)
    {
        const int Discontinuity = 1, Silent = 2, TimestampError = 4;
        bool estimated = (flags & TimestampError) != 0 || qpc <= 0 || qpc > now + 100000 || qpc < now - 10000000;
        // 48 kHz does not divide the 10 MHz clock. Scale the absolute offset,
        // not a rounded per-sample period, so the error never accumulates.
        long first = ((estimated ? now : qpc) - origin) * Samples / 200000 - (estimated ? count : 0);
        // Preserve sample continuity across minor clock jitter; re-anchor at
        // gaps rather than concatenating audio across missing packets.
        if (end >= 0 && (flags & Discontinuity) == 0 && Math.Abs(first - end) < (estimated ? Samples : Samples / 10)) first = end;
        end = first + count;
        if ((flags & Silent) != 0) return;
        long cursor = Math.Max(first, next * Samples);
        while (cursor < end)
        {
            long key = cursor / Samples;
            int offset = (int)(cursor % Samples);
            int take = (int)Math.Min(end - cursor, Samples - offset);
            byte[] frame;
            if (!frames.TryGetValue(key, out frame)) frames.Add(key, frame = new byte[Silence.Length]);
            Marshal.Copy(IntPtr.Add(data, (int)(cursor - first) * width), frame, offset * width, take * width);
            cursor += take;
        }
    }

    internal string Read(long index)
    {
        byte[] frame;
        if (!frames.TryGetValue(index, out frame)) frame = Silence;
        frames.Remove(index);
        return string.Format(CultureInfo.InvariantCulture, "{{\"channel\":\"{0}\",\"atMs\":{1},\"pcm\":\"{2}\"}}",
                             channel, index * 20, Convert.ToBase64String(frame));
    }

}

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class Activation : IActivationHandler, IAgileObject
{
    [DllImport("Mmdevapi.dll", ExactSpelling = true, CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void ActivateAudioInterfaceAsync(string path, ref Guid iid, ref Variant variant,
                                                   IActivationHandler callback, out IActivationOperation operation);
    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref Variant value);

    readonly ManualResetEvent done = new ManualResetEvent(false);
    IAudioClient client;
    Exception error;

    public int ActivateCompleted(IActivationOperation operation)
    {
        try
        {
            int result;
            object instance;
            operation.GetActivateResult(out result, out instance);
            Marshal.ThrowExceptionForHR(result);
            client = (IAudioClient)instance;
        }
        catch (Exception e) { error = e; }
        finally { done.Set(); }
        return 0;
    }

    internal static IAudioClient Loopback(int pid)
    {
        // VT_BLOB: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK, target PID,
        // PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE (never EXCLUDE).
        var blob = new Variant { Type = 65, Value = 12, Pointer = Marshal.AllocCoTaskMem(12) };
        try
        {
            Marshal.Copy(new int[] { 1, pid, 0 }, 0, blob.Pointer, 3);
            Guid iid = typeof(IAudioClient).GUID;
            var callback = new Activation();
            IActivationOperation operation;
            ActivateAudioInterfaceAsync(@"VAD\Process_Loopback", ref iid, ref blob, callback, out operation);
            if (!callback.done.WaitOne(10000)) throw new TimeoutException();
            GC.KeepAlive(operation);
            if (callback.error != null) throw callback.error;
            return callback.client;
        }
        finally { Marshal.FreeCoTaskMem(blob.Pointer); }
    }

    internal static IAudioClient Microphone()
    {
        var devices = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        IMMDevice device;
        devices.GetDefaultAudioEndpoint(1, 0, out device); // eCapture, eConsole
        IPropertyStore store;
        device.OpenPropertyStore(0, out store);
        var key = new PropertyKey { Format = new Guid("1DA5D803-D492-4EDD-8C23-E0C0FFEE7F0E"), Id = 0 };
        Variant form;
        store.GetValue(ref key, out form); // PKEY_AudioEndpoint_FormFactor: VT_UI4
        try
        {
            if (form.Type != 19 || (form.Value != 4 && form.Value != 5))
                throw new NotSupportedException(); // only Microphone / Headset, not Stereo Mix
        }
        finally { PropVariantClear(ref form); }
        Guid iid = typeof(IAudioClient).GUID;
        IAudioClient audio;
        device.Activate(ref iid, 23, IntPtr.Zero, out audio);
        return audio;
    }
}

// COM vtables in SDK order. Unused methods are slots only. For imported
// methods the CLR converts failed HRESULTs (including device loss) to errors.
[StructLayout(LayoutKind.Sequential, Pack = 2)]
struct WaveFormat
{
    internal ushort Tag, Channels;
    internal int Rate, BytesPerSecond;
    internal ushort Align, Bits, Extra;
}
[StructLayout(LayoutKind.Sequential)]
struct Variant
{
    internal ushort Type, Reserved1, Reserved2, Reserved3;
    internal int Value;
    internal IntPtr Pointer;
}
[StructLayout(LayoutKind.Sequential)]
struct PropertyKey { internal Guid Format; internal int Id; }

// Activation completes on an arbitrary MTA thread. No callback state is
// thread-affine; the event publishes the result to the capture worker.
[ComVisible(true), Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAgileObject { }
[ComVisible(true), Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IActivationHandler
{
    [PreserveSig] int ActivateCompleted(IActivationOperation operation);
}
[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IActivationOperation
{
    void GetActivateResult(out int result, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumerator { }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator
{
    void EnumAudioEndpoints();
    void GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice
{
    void Activate(ref Guid iid, int context, IntPtr parameters, out IAudioClient audio);
    void OpenPropertyStore(int mode, out IPropertyStore store);
}
[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore
{
    void GetCount();
    void GetAt();
    void GetValue(ref PropertyKey key, out Variant value);
}
[ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient
{
    void Initialize(int share, uint flags, long duration, long period, ref WaveFormat format, IntPtr session);
    void GetBufferSize();
    void GetStreamLatency();
    void GetCurrentPadding();
    void IsFormatSupported();
    void GetMixFormat();
    void GetDevicePeriod();
    void Start();
    void Stop();
    void Reset();
    void SetEventHandle(IntPtr handle);
    void GetService(ref Guid iid, out IAudioCaptureClient capture);
}
[ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient
{
    void GetBuffer(out IntPtr data, out int frames, out int flags, out long position, out long qpc);
    void ReleaseBuffer(int frames);
    void GetNextPacketSize(out int frames);
}
