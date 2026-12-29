// Read-only render session metadata. Never activate an audio stream.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

static class Sources
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Entry
    {
        internal int size, usage, pid;
        internal IntPtr heap;
        internal int module, threads, parent, priority, flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] internal string name;
    }
    [DllImport("kernel32.dll")] static extern SafeFileHandle CreateToolhelp32Snapshot(int flags, int pid);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool Process32FirstW(SafeFileHandle snapshot, ref Entry entry);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool Process32NextW(SafeFileHandle snapshot, ref Entry entry);
    [DllImport("kernel32.dll")] static extern SafeWaitHandle OpenProcess(int rights, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(SafeWaitHandle handle, out long start, out long exit, out long kernel, out long user);
    [DllImport("kernel32.dll")] static extern int WaitForSingleObject(SafeWaitHandle handle, int milliseconds);
    [DllImport("kernel32.dll")] static extern void GetSystemTimeAsFileTime(out long time);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(SafeWaitHandle handle, int flags, StringBuilder path, ref int size);

    static Dictionary<int,Entry> Snapshot()
    {
        var tree = new Dictionary<int,Entry>();
        using (var snapshot = CreateToolhelp32Snapshot(2, 0)) // TH32CS_SNAPPROCESS
        {
            var entry = new Entry { size = Marshal.SizeOf(typeof(Entry)) };
            if (snapshot.IsInvalid || !Process32FirstW(snapshot, ref entry)) throw new InvalidOperationException();
            do { tree.Add(entry.pid, entry); } while (Process32NextW(snapshot, ref entry));
            if (Marshal.GetLastWin32Error() != 18) throw new InvalidOperationException(); // ERROR_NO_MORE_FILES
        }
        return tree;
    }

    static long Created(int pid)
    {
        using (var handle = OpenProcess(0x101000, false, pid)) // SYNCHRONIZE | QUERY_LIMITED_INFORMATION
        {
            long start, exit, kernel, user;
            return !handle.IsInvalid && GetProcessTimes(handle, out start, out exit, out kernel, out user) &&
                WaitForSingleObject(handle, 0) == 258 ? start : 0; // WAIT_TIMEOUT = still alive
        }
    }

    static IEnumerable<object> List()
    {
        long before;
        GetSystemTimeAsFileTime(out before);
        var tree = Snapshot();
        var sessions = new Dictionary<int,bool>();
        IDevices devices;
        ((IDeviceEnumerator)new DeviceEnumerator()).EnumAudioEndpoints(0, 1, out devices); // eRender, DEVICE_STATE_ACTIVE
        int count;
        devices.GetCount(out count);
        for (int i = 0; i < count; i++)
        {
            IDevice device;
            devices.Item(i, out device);
            Guid iid = typeof(IManager).GUID;
            IManager manager;
            device.Activate(ref iid, 23, IntPtr.Zero, out manager);
            ISessions items;
            manager.GetSessionEnumerator(out items);
            int length;
            items.GetCount(out length);
            for (int j = 0; j < length; j++)
            {
                IControl control;
                items.GetSession(j, out control);
                var session = (IControl2)control;
                int pid, state;
                // S_OK only: no ambiguous shared-process sessions or system sounds.
                if (session.GetProcessId(out pid) != 0 || pid <= 0 || session.IsSystemSoundsSession() != 1) continue;
                session.GetState(out state);
                if (state == 1 || (state == 0 && !sessions.ContainsKey(pid))) sessions[pid] = state == 1;
            }
        }
        // Meeting apps may create their render session only after joining.
        // Offer their top-level process, never the entire desktop.
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "Feishu.exe", "Lark.exe", "Zoom.exe", "wemeetapp.exe", "TencentMeeting.exe", "VooVMeeting.exe"
        };
        var missing = new List<int>();
        foreach (var item in tree.Values)
            if (names.Contains(item.name) && item.parent > 0 && !tree.ContainsKey(item.parent)) missing.Add(item.parent);
        foreach (var key in missing)
        {
            using (var handle = OpenProcess(0x1000, false, key))
            {
                int size=32768;
                var path = new StringBuilder(size);
                if (handle.IsInvalid || !QueryFullProcessImageName(handle,0,path,ref size)) continue;
                string name = System.IO.Path.GetFileName(path.ToString());
                if (names.Contains(name) && Created(key)>0) tree[key] = new Entry {pid=key,name=name};
            }
        }
        foreach (var item in tree.Values)
        {
            Entry parent;
            if (!names.Contains(item.name) || sessions.ContainsKey(item.pid)) continue;
            if (tree.TryGetValue(item.parent, out parent) && names.Contains(parent.name)) continue;
            sessions[item.pid] = false;
        }
        foreach (var pair in sessions)
        {
            int pid = pair.Key;
            Entry entry;
            if (!tree.TryGetValue(pid, out entry)) continue;
            long start = Created(pid);
            if (start <= 0 || start > before) continue; // PID replaced during enumeration
            var ancestors = new List<int>();
            long child = start;
            Entry parent;
            while (entry.parent > 0 && tree.TryGetValue(entry.parent, out parent))
            {
                long created = Created(parent.pid);
                if (created > child) break; // recycled parent PID
                if (parent.pid == pid || ancestors.Contains(parent.pid)) throw new InvalidOperationException();
                ancestors.Add(parent.pid);
                if (created > 0) child = created;
                entry = parent;
            }
            if (Created(pid) == start)
                yield return new { pid, started = start.ToString(CultureInfo.InvariantCulture), name = tree[pid].name, active = pair.Value, ancestors };
        }
    }

    [MTAThread]
    static int Main()
    {
        try
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            Console.WriteLine(new JavaScriptSerializer().Serialize(List()));
            return 0;
        }
        catch (Exception) { return 1; }
    }
}

// Only the relevant COM vtable prefixes are declared. Unused slots are placeholders.
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator {}
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDeviceEnumerator { void EnumAudioEndpoints(int flow, int mask, out IDevices devices); }
[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevices { void GetCount(out int count); void Item(int index, out IDevice device); }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevice { void Activate(ref Guid iid, int context, IntPtr parameters, out IManager manager); }
[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IManager { void Unused1(); void Unused2(); void GetSessionEnumerator(out ISessions sessions); }
[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessions { void GetCount(out int count); void GetSession(int index, out IControl session); }
[ComImport, Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IControl {}
[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IControl2
{
    void GetState(out int state);
    void Unused2(); void Unused3(); void Unused4(); void Unused5(); void Unused6();
    void Unused7(); void Unused8(); void Unused9(); void Unused10(); void Unused11();
    [PreserveSig] int GetProcessId(out int pid);
    [PreserveSig] int IsSystemSoundsSession();
}
