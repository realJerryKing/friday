// Synthetic memory only. Compile with /main:TimelineTest, never Capture.Main.
using System;
using System.Runtime.InteropServices;

static class TimelineTest
{
    static void Check(bool ok) { if (!ok) throw new Exception("Bad PCM timeline"); }
    static void Main()
    {
        foreach (bool podcast in new bool[] {false, true})
        {
            int width = podcast ? 3 : 2, samples = podcast ? 960 : 320;
            var track = new PcmTimeline("mic", podcast);
            Check(track.Format.Rate == samples * 50 && track.Format.Bits == width * 8);
            Check(track.Format.BytesPerSecond == width * samples * 50);
            long origin = 10000000L, index = 4 * 3600 * 50;
            long when = origin + index * 200000 + 100000;
            var source = new byte[samples * width];
            for (int i = 0; i < source.Length; i++) source[i] = (byte)(1 + i % 251);
            var handle = GCHandle.Alloc(source, GCHandleType.Pinned);
            try { track.Place(handle.AddrOfPinnedObject(), samples, 0, when, origin, when, index); }
            finally { handle.Free(); }
            for (int step = 0; step < 3; step++)
            {
                var expected = new byte[source.Length];
                int half = source.Length / 2;
                if (step < 2) Array.Copy(source, step * half, expected, (1 - step) * half, half);
                var frame = track.Read(index + step);
                Check(frame.Contains(Convert.ToBase64String(expected)));
                Check(frame.Contains("\"atMs\":" + ((index + step) * 20) + ","));
            }
        }
        Console.WriteLine("Synthetic 16/48 kHz timing and packet split passed.");
    }
}
