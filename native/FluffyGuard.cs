using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

// Reports that a person used the mouse or keyboard, or pressed Escape twice,
// while a Scold task runs. It never reports which key was pressed or where the
// pointer is, ignores input injected by software, and exits with its parent.
internal static class FluffyGuard
{
    [StructLayout(LayoutKind.Sequential)] private struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] private struct KeyInfo { public uint vk, scan, flags, time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] private struct MouseInfo { public Point point; public uint data, flags, time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] private struct Message { public IntPtr window; public uint id; public UIntPtr w; public IntPtr l; public uint time; public Point point; public uint extra; }
    private delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetWindowsHookEx(int kind, HookProc proc, IntPtr module, uint thread);
    [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] private static extern int GetMessage(out Message message, IntPtr window, uint min, uint max);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string name);

    // Hooks must return quickly, so another thread writes to the pipe.
    private static readonly BlockingCollection<string> Events = new BlockingCollection<string>(64);
    // Keep the delegates alive for as long as Windows can call them.
    private static readonly HookProc KeyboardProc = OnKey, MouseProc = OnMouse;
    private static long lastEscape = -10000, lastUser = -10000, moveStart = -10000;
    private static bool escapeDown;
    private static Point moveFrom;
    private static readonly Stopwatch Clock = Stopwatch.StartNew();

    private static void User()
    {
        long now = Clock.ElapsedMilliseconds;
        if (now - lastUser < 200) return;
        lastUser = now; Events.TryAdd("user");
    }

    private static IntPtr OnKey(int code, IntPtr w, IntPtr l)
    {
        if (code >= 0)
        {
            KeyInfo info = (KeyInfo)Marshal.PtrToStructure(l, typeof(KeyInfo));
            bool down = w.ToInt64() == 0x100 || w.ToInt64() == 0x104;
            if ((info.flags & 0x10) == 0)
            {
                if (info.vk == 0x1B)
                {
                    // Holding Escape repeats the key-down message; count presses only.
                    if (down && !escapeDown)
                    {
                        long now = Clock.ElapsedMilliseconds;
                        if (now - lastEscape <= 1000) { lastEscape = -10000; Events.TryAdd("escape-twice"); }
                        else lastEscape = now;
                    }
                    escapeDown = down;
                }
                else if (down) { lastEscape = -10000; User(); }
            }
        }
        return CallNextHookEx(IntPtr.Zero, code, w, l);
    }

    private static IntPtr OnMouse(int code, IntPtr w, IntPtr l)
    {
        if (code >= 0)
        {
            MouseInfo info = (MouseInfo)Marshal.PtrToStructure(l, typeof(MouseInfo));
            if ((info.flags & 0x01) == 0)
            {
                if (w.ToInt64() != 0x200) User();
                else
                {
                    // A nudge of the desk is not a takeover: need 24 pixels within half a second.
                    long now = Clock.ElapsedMilliseconds;
                    if (now - moveStart > 500) { moveStart = now; moveFrom = info.point; }
                    else if (Math.Abs(info.point.X - moveFrom.X) + Math.Abs(info.point.Y - moveFrom.Y) >= 24) { moveStart = -10000; User(); }
                }
            }
        }
        return CallNextHookEx(IntPtr.Zero, code, w, l);
    }

    private static int Main()
    {
        IntPtr module = GetModuleHandle(null);
        IntPtr keyboard = SetWindowsHookEx(13, KeyboardProc, module, 0);
        IntPtr mouse = SetWindowsHookEx(14, MouseProc, module, 0);
        if (keyboard == IntPtr.Zero || mouse == IntPtr.Zero) { Console.Error.WriteLine("Windows did not allow input monitoring."); return 1; }
        Thread writer = new Thread(delegate()
        {
            try
            {
                Console.WriteLine("ready"); Console.Out.Flush();
                foreach (string item in Events.GetConsumingEnumerable()) { Console.WriteLine(item); Console.Out.Flush(); }
            }
            catch (System.IO.IOException) { Environment.Exit(0); }
        });
        writer.IsBackground = true; writer.Start();
        Thread parent = new Thread(delegate() { while (Console.In.Read() >= 0) { } Environment.Exit(0); });
        parent.IsBackground = true; parent.Start();
        Message message;
        while (GetMessage(out message, IntPtr.Zero, 0, 0) > 0) { }
        UnhookWindowsHookEx(keyboard); UnhookWindowsHookEx(mouse);
        return 0;
    }
}
