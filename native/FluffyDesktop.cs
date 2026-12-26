using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Automation.Text;

public sealed class DesktopJob
{
    public string windowHandle { get; set; }
    public int width { get; set; }
    public int height { get; set; }
    public bool fullDesktop { get; set; }
    public bool backgroundControl { get; set; }
    public bool strictBackground { get; set; }
    public bool reportProgress { get; set; }
    public bool reportActionProgress { get; set; }
    public int screenLeft { get; set; }
    public int screenTop { get; set; }
    public int screenWidth { get; set; }
    public int screenHeight { get; set; }
    public DesktopAction[] actions { get; set; }
}

public sealed class DesktopAction
{
    public string type { get; set; }
    public int? x { get; set; }
    public int? y { get; set; }
    public int? toX { get; set; }
    public int? toY { get; set; }
    public string text { get; set; }
    public string key { get; set; }
    public string direction { get; set; }
    public int elementId { get; set; }
    public string expectedName { get; set; }
    public int amount { get; set; }
}

public sealed class ElementHint
{
    public int id { get; set; }
    public string name { get; set; }
    public string role { get; set; }
    public bool enabled { get; set; }
    public bool strictBackgroundSupported { get; set; }
    public string automationId { get; set; }
    public string help { get; set; }
    public int x { get; set; }
    public int y { get; set; }
    public int width { get; set; }
    public int height { get; set; }
}

internal static class FluffyDesktop
{
    [StructLayout(LayoutKind.Sequential)] private struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] private struct MouseInput
    {
        public int dx, dy;
        public uint mouseData, flags, time;
        public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Sequential)] private struct KeyInput
    {
        public ushort vk, scan;
        public uint flags, time;
        public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Sequential)] private struct HardwareInput { public uint message; public ushort low, high; }
    [StructLayout(LayoutKind.Explicit)] private struct InputData
    {
        [FieldOffset(0)] public MouseInput mouse;
        [FieldOffset(0)] public KeyInput key;
        [FieldOffset(0)] public HardwareInput hardware;
    }
    [StructLayout(LayoutKind.Sequential)] private struct Input { public uint type; public InputData data; }

    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll")] private static extern int GetDlgCtrlID(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder name, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern IntPtr SendMessageTimeout(
        IntPtr window, uint message, IntPtr wParam, string lParam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SendMessageTimeout(
        IntPtr window, uint message, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, IntPtr processId);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint from, uint to, bool attach);
    [DllImport("user32.dll")] private static extern bool BringWindowToTop(IntPtr window);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window, uint command);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] private static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
    [DllImport("user32.dll", SetLastError = true)] private static extern uint SendInput(uint count, Input[] inputs, int size);
    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect rect, int size);

    private static IntPtr target;
    private static int width, height;
    private static bool fullDesktop;
    private static bool backgroundControl;
    private static bool strictBackground;
    private static volatile bool cancelled;
    private static Rect desktopBounds;
    private static readonly object WorkflowRecordLock = new object();
    private static string LastWorkflowEvent = "";
    private static DateTime LastWorkflowEventAt = DateTime.MinValue;
    private static int WorkflowEventCount;
    private static bool WorkflowLimitReported;
    private static readonly HashSet<string> WorkflowClickRoles = new HashSet<string> { "Button", "MenuItem", "Hyperlink", "CheckBox", "RadioButton", "TabItem", "TreeItem", "ListItem", "ComboBox" };
    private static readonly Regex SensitiveWorkflowLabel = new Regex(@"\b(password|passcode|one.time|otp|credit[\W_]*card|card[\W_]*number|cvv|secret|private[\W_]*key|recovery[\W_]*code)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static void ResetWorkflowEventDebounce()
    {
        lock (WorkflowRecordLock) { LastWorkflowEvent = ""; LastWorkflowEventAt = DateTime.MinValue; }
    }
    private static void CheckCancelled()
    {
        if (cancelled) throw new OperationCanceledException("Desktop input cancelled.");
    }
    private static readonly Dictionary<string, ushort> Keys = new Dictionary<string, ushort> {
        { "ENTER", 13 }, { "TAB", 9 }, { "ESC", 27 }, { "BACKSPACE", 8 }, { "HOME", 36 }, { "END", 35 },
        { "PAGEUP", 33 }, { "PAGEDOWN", 34 }, { "ARROWLEFT", 37 }, { "ARROWUP", 38 }, { "ARROWRIGHT", 39 }, { "ARROWDOWN", 40 },
        { "A", 65 }, { "B", 66 }, { "C", 67 }, { "F", 70 }, { "H", 72 }, { "I", 73 },
        { "L", 76 }, { "N", 78 }, { "O", 79 }, { "P", 80 }, { "R", 82 }, { "S", 83 }, { "T", 84 }, { "U", 85 }, { "W", 87 },
        { "V", 86 }, { "Y", 89 }, { "Z", 90 }, { "1", 49 }, { "2", 50 }, { "3", 51 }, { "4", 52 }, { "5", 53 },
        { "6", 54 }, { "7", 55 }, { "8", 56 }, { "9", 57 }, { "0", 48 }, { "F4", 115 }, { "F5", 116 }, { "F6", 117 }
    };

    private static bool BelongsToTarget(IntPtr window)
    {
        if (window == IntPtr.Zero) return false;
        IntPtr root = GetAncestor(window, 2);
        if (root == IntPtr.Zero) root = window;
        for (int i = 0; i < 12 && root != IntPtr.Zero; i++)
        {
            if (root == target) return true;
            root = GetWindow(root, 4);
        }
        return false;
    }
    private static void Focus()
    {
        if (fullDesktop)
        {
            IntPtr foreground = GetForegroundWindow();
            if (foreground == IntPtr.Zero || !IsWindowVisible(foreground))
                throw new InvalidOperationException("Windows has no active desktop window. Return to the desktop and retry.");
            return;
        }
        if (!IsWindow(target) || !IsWindowVisible(target) || IsIconic(target))
            throw new InvalidOperationException("Restore and select the target window before trying again.");
        if (!BelongsToTarget(GetForegroundWindow()))
        {
            SetForegroundWindow(target);
            if (!BelongsToTarget(GetForegroundWindow()))
            {
                // Windows may decline the initial request from this helper
                // process. Temporarily share the foreground input queue while
                // bringing the explicitly selected window forward.
                uint currentThread = GetCurrentThreadId();
                uint foregroundThread = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
                uint targetThread = GetWindowThreadProcessId(target, IntPtr.Zero);
                bool attachedForeground = false, attachedTarget = false;
                try
                {
                    if (foregroundThread != 0 && foregroundThread != currentThread)
                        attachedForeground = AttachThreadInput(currentThread, foregroundThread, true);
                    if (targetThread != 0 && targetThread != currentThread && targetThread != foregroundThread)
                        attachedTarget = AttachThreadInput(currentThread, targetThread, true);
                    BringWindowToTop(target);
                    SetForegroundWindow(target);
                }
                finally
                {
                    if (attachedTarget) AttachThreadInput(currentThread, targetThread, false);
                    if (attachedForeground) AttachThreadInput(currentThread, foregroundThread, false);
                }
            }
            // Return as soon as Windows grants foreground focus. Keep the same
            // upper bound for slower apps without charging every action 300 ms.
            for (int attempt = 0; attempt < 15 && !BelongsToTarget(GetForegroundWindow()); attempt++)
                Thread.Sleep(20);
        }
        if (!BelongsToTarget(GetForegroundWindow()))
            throw new InvalidOperationException("Click the selected app to bring it forward, then try again.");
    }
    private static Rect Bounds()
    {
        if (fullDesktop) return desktopBounds;
        Rect rect;
        try
        {
            if (DwmGetWindowAttribute(target, 9, out rect, Marshal.SizeOf(typeof(Rect))) == 0 &&
                rect.Right > rect.Left && rect.Bottom > rect.Top) return rect;
        }
        catch (DllNotFoundException) { }
        catch (EntryPointNotFoundException) { }
        if (!GetWindowRect(target, out rect) || rect.Right <= rect.Left || rect.Bottom <= rect.Top)
            throw new InvalidOperationException("The selected window has no usable bounds.");
        return rect;
    }
    private static Point Position(int? x, int? y)
    {
        if (!x.HasValue || !y.HasValue || x.Value < 0 || y.Value < 0 || x.Value >= width || y.Value >= height)
            throw new InvalidOperationException("A pointer position is outside the window preview.");
        Rect rect = Bounds();
        Point p = new Point {
            X = rect.Left + (int)Math.Floor((double)x.Value / width * (rect.Right - rect.Left)),
            Y = rect.Top + (int)Math.Floor((double)y.Value / height * (rect.Bottom - rect.Top))
        };
        return p;
    }
    private static void ValidateMove(Point point)
    {
        if (fullDesktop)
        {
            Rect rect = Bounds();
            if (point.X < rect.Left || point.X >= rect.Right || point.Y < rect.Top || point.Y >= rect.Bottom)
                throw new InvalidOperationException("The pointer position is outside the selected display.");
        }
        else if (!BelongsToTarget(WindowFromPoint(point)))
            throw new InvalidOperationException("Another window covers that position. Move it aside and retry.");
    }
    private static void Move(Point point)
    {
        ValidateMove(point);
        if (!SetCursorPos(point.X, point.Y)) throw new InvalidOperationException("Windows could not move the pointer.");
    }
    private static void MoveAnimated(Point destination)
    {
        // Validate the actual action target, then glide the visible OS pointer
        // to it in short eased steps. Intermediate travel never clicks or types.
        ValidateMove(destination);
        Point start;
        if (!GetCursorPos(out start))
        {
            if (!SetCursorPos(destination.X, destination.Y)) throw new InvalidOperationException("Windows could not move the pointer.");
            return;
        }
        double dx = destination.X - start.X, dy = destination.Y - start.Y;
        double distance = Math.Sqrt(dx * dx + dy * dy);
        if (distance < 1) return;
        int steps = Math.Max(2, Math.Min(7, (int)Math.Ceiling(distance / 160.0)));
        for (int step = 1; step <= steps; step++)
        {
            CheckCancelled();
            double progress = (double)step / steps;
            double eased = 1 - Math.Pow(1 - progress, 3);
            int x = start.X + (int)Math.Round(dx * eased);
            int y = start.Y + (int)Math.Round(dy * eased);
            if (!SetCursorPos(x, y)) throw new InvalidOperationException("Windows could not move the pointer.");
            if (step < steps) Thread.Sleep(8);
        }
    }
    private static Input KeyEvent(ushort vk, ushort scan, uint flags)
    {
        Input item = new Input();
        item.type = 1;
        item.data.key.vk = vk;
        item.data.key.scan = scan;
        item.data.key.flags = flags;
        return item;
    }
    private static Input MouseEvent(uint flags, uint data)
    {
        Input item = new Input();
        item.type = 0;
        item.data.mouse.flags = flags;
        item.data.mouse.mouseData = data;
        return item;
    }
    private static void Send(Input[] inputs)
    {
        if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != (uint)inputs.Length)
            throw new InvalidOperationException("Windows did not accept the input for this app.");
    }
    private static void Mouse(uint flags, uint data) { Send(new Input[] { MouseEvent(flags, data) }); }
    private static bool TryResolveKey(string key, out ushort vk)
    {
        if (Keys.TryGetValue(key, out vk)) return true;
        if (key.Length == 1 && ((key[0] >= 'A' && key[0] <= 'Z') || (key[0] >= '0' && key[0] <= '9')))
        { vk = (ushort)key[0]; return true; }
        int function;
        if (key.Length >= 2 && key[0] == 'F' && Int32.TryParse(key.Substring(1), out function) && function >= 1 && function <= 12)
        { vk = (ushort)(111 + function); return true; }
        vk = 0; return false;
    }
    private static void PressKey(string name)
    {
        string[] parts = (name ?? "").ToUpperInvariant().Split('+');
        ushort vk;
        if (parts.Length < 1 || parts.Length > 3 || !TryResolveKey(parts[parts.Length - 1], out vk))
            throw new InvalidOperationException("Unsupported key.");
        List<ushort> modifiers = new List<ushort>();
        for (int i = 0; i < parts.Length - 1; i++)
        {
            if (parts[i] == "CTRL") modifiers.Add(17);
            else if (parts[i] == "SHIFT") modifiers.Add(16);
            else if (parts[i] == "ALT") modifiers.Add(18);
            else throw new InvalidOperationException("Unsupported key modifier.");
        }
        List<Input> inputs = new List<Input>();
        foreach (ushort mod in modifiers) inputs.Add(KeyEvent(mod, 0, 0));
        uint flags = vk >= 33 && vk <= 40 ? 1u : 0u;
        inputs.Add(KeyEvent(vk, 0, flags)); inputs.Add(KeyEvent(vk, 0, flags | 2u));
        for (int i = modifiers.Count - 1; i >= 0; i--) inputs.Add(KeyEvent(modifiers[i], 0, 2));
        Send(inputs.ToArray());
    }
    private static void TypeText(string text)
    {
        if (String.IsNullOrEmpty(text) || text.Length > 8000) throw new InvalidOperationException("Unsupported text length.");
        List<Input> inputs = new List<Input>();
        for (int i = 0; i < text.Length; i++)
        {
            CheckCancelled();
            char ch = text[i];
            if (ch == '\r' && i + 1 < text.Length && text[i + 1] == '\n') continue;
            if (ch == '\r' || ch == '\n' || ch == '\t')
            {
                ushort vk = (ushort)(ch == '\t' ? 9 : 13);
                inputs.Add(KeyEvent(vk, 0, 0)); inputs.Add(KeyEvent(vk, 0, 2));
            }
            else
            {
                inputs.Add(KeyEvent(0, ch, 4)); inputs.Add(KeyEvent(0, ch, 6));
            }
            if (inputs.Count >= 200 || i == text.Length - 1)
            {
                Focus(); Send(inputs.ToArray()); inputs.Clear();
                Thread.Sleep(10);
            }
        }
        if (inputs.Count > 0) { Focus(); Send(inputs.ToArray()); }
    }
    private static void Run(DesktopAction action)
    {
        CheckCancelled();
        if (strictBackground && (action.type == "uia_click" || action.type == "uia_type")) { RunBackgroundAccessible(action); return; }
        if (strictBackground && action.type != "uia_click" && action.type != "uia_type")
            throw new InvalidOperationException("This action needs foreground input. Turn off strict background control to continue.");
        if (action.type == "uia_select_text") { Focus(); SelectAccessibleText(action); return; }
        if (action.type == "uia_scroll") { Focus(); ScrollAccessible(action); return; }
        if (backgroundControl && action.type == "uia_click") { InvokeAccessible(action); return; }
        if (backgroundControl && action.type == "uia_type") { SetAccessibleValue(action); return; }
        Focus();
        if (action.type == "uia_click") { InvokeAccessible(action); return; }
        if (action.type == "uia_type") { SetAccessibleValue(action); return; }
        if (action.type == "click" || action.type == "double_click" || action.type == "right_click")
        {
            MoveAnimated(Position(action.x, action.y));
            uint down = action.type == "right_click" ? 8u : 2u;
            uint up = action.type == "right_click" ? 16u : 4u;
            int count = action.type == "double_click" ? 2 : 1;
            for (int i = 0; i < count; i++)
            {
                CheckCancelled();
                Mouse(down, 0);
                try { Thread.Sleep(35); }
                finally { Mouse(up, 0); }
                if (i + 1 < count) Thread.Sleep(45);
            }
        }
        else if (action.type == "drag")
        {
            Point start = Position(action.x, action.y), end = Position(action.toX, action.toY);
            MoveAnimated(start); Mouse(2, 0);
            try
            {
                for (int i = 1; i <= 8; i++)
                {
                    CheckCancelled();
                    Move(new Point { X = start.X + (end.X - start.X) * i / 8, Y = start.Y + (end.Y - start.Y) * i / 8 });
                    if (i < 8) Thread.Sleep(10);
                }
            }
            finally { Mouse(4, 0); }
        }
        else if (action.type == "type") TypeText(action.text);
        else if (action.type == "key")
        {
            // Activation keys can bypass the exact-control review used for clicks.
            if (action.key == "ENTER")
            {
                AutomationElement focused = AutomationElement.FocusedElement;
                string name = focused == null ? "" : (focused.Current.Name ?? "");
                if (Regex.IsMatch(name, @"\b(send|submit|purchase|buy|checkout|pay|payment|transfer|delete|remove|publish|post|book|booking|share|grant access|revoke access|invite|change password|security setting|permission change|confirm order)\b", RegexOptions.IgnoreCase))
                    throw new InvalidOperationException("This focused control requires exact-action review. Use its named accessibility control for activation.");
            }
            PressKey(action.key);
        }
        else if (action.type == "scroll")
        {
            if (action.amount < 1 || action.amount > 4) throw new InvalidOperationException("Unsupported scroll amount.");
            MoveAnimated(Position(action.x ?? width / 2, action.y ?? height / 2));
            bool horizontal = action.direction == "left" || action.direction == "right";
            if (!horizontal && action.direction != "up" && action.direction != "down") throw new InvalidOperationException("Unsupported scroll direction.");
            int delta = 120 * action.amount * ((action.direction == "down" || action.direction == "left") ? -1 : 1);
            Mouse(horizontal ? 0x1000u : 0x0800u, unchecked((uint)delta));
        }
        else throw new InvalidOperationException("Unsupported action.");
        // The next screenshot or action batch naturally gives the app time to
        // react. Keep a short settle window without adding 180 ms per action.
        Thread.Sleep(40);
    }
    private static AutomationElement FindAccessible(DesktopAction action)
    {
        AutomationElement root = AutomationElement.FromHandle(fullDesktop ? GetForegroundWindow() : target);
        if (root == null) throw new InvalidOperationException("The selected app has no accessibility tree.");
        CacheRequest cache = new CacheRequest();
        cache.TreeScope = TreeScope.Element;
        cache.Add(AutomationElement.NameProperty); cache.Add(AutomationElement.BoundingRectangleProperty);
        cache.Add(AutomationElement.IsOffscreenProperty); cache.Add(AutomationElement.IsPasswordProperty);
        cache.Add(AutomationElement.ControlTypeProperty); cache.Add(AutomationElement.AutomationIdProperty);
        cache.Add(AutomationElement.IsEnabledProperty); cache.Add(AutomationElement.IsKeyboardFocusableProperty);
        Queue<AutomationElement> pending = new Queue<AutomationElement>();
        pending.Enqueue(root.GetUpdatedCache(cache));
        TreeWalker walker = TreeWalker.ControlViewWalker;
        int found = 0;
        for (int visited = 0; pending.Count > 0 && visited < 160; visited++)
        {
            AutomationElement element = pending.Dequeue();
            try
            {
                var info = element.Cached;
                Rect bounds = Bounds();
                string name = (info.Name ?? "").Trim();
                if (!info.IsOffscreen && !info.IsPassword && info.IsEnabled && !info.BoundingRectangle.IsEmpty &&
                    info.BoundingRectangle.Left >= bounds.Left && info.BoundingRectangle.Top >= bounds.Top &&
                    info.BoundingRectangle.Right <= bounds.Right && info.BoundingRectangle.Bottom <= bounds.Bottom &&
                    name.Length > 0)
                {
                    if (found == action.elementId)
                    {
                        string observedName = name.Length > 160 ? name.Substring(0, 160) : name;
                        if (!String.Equals(observedName, action.expectedName, StringComparison.Ordinal))
                            throw new InvalidOperationException("The accessible control changed after the preview. Capture it again.");
                        if (action.x.HasValue && action.y.HasValue)
                        {
                            double centerX = (info.BoundingRectangle.Left + info.BoundingRectangle.Right) / 2.0;
                            double centerY = (info.BoundingRectangle.Top + info.BoundingRectangle.Bottom) / 2.0;
                            int imageX = (int)Math.Round((centerX - bounds.Left) * width / Math.Max(1.0, bounds.Right - bounds.Left));
                            int imageY = (int)Math.Round((centerY - bounds.Top) * height / Math.Max(1.0, bounds.Bottom - bounds.Top));
                            if (Math.Abs(imageX - action.x.Value) > Math.Max(100, width / 5) ||
                                Math.Abs(imageY - action.y.Value) > Math.Max(100, height / 5))
                                throw new InvalidOperationException("The accessible control moved after the preview. Capture it again.");
                        }
                        return element;
                    }
                    found++;
                }
                AutomationElement child = walker.GetFirstChild(element, cache);
                for (int count = 0; child != null && count < 100 && pending.Count < 250; count++)
                { pending.Enqueue(child); child = walker.GetNextSibling(child, cache); }
            }
            catch (ElementNotAvailableException) { }
        }
        throw new InvalidOperationException("The accessible control is no longer available.");
    }
    private static Point AccessiblePreviewPoint(AutomationElement element)
    {
        System.Windows.Rect elementBounds = element.Current.BoundingRectangle;
        Rect frame = Bounds();
        if (elementBounds.IsEmpty || elementBounds.Left < frame.Left || elementBounds.Top < frame.Top ||
            elementBounds.Right > frame.Right || elementBounds.Bottom > frame.Bottom)
            throw new InvalidOperationException("The accessible control is outside the selected window. Capture it again.");
        double centerX = (elementBounds.Left + elementBounds.Right) / 2.0;
        double centerY = (elementBounds.Top + elementBounds.Bottom) / 2.0;
        int x = (int)Math.Round((centerX - frame.Left) * width / Math.Max(1.0, frame.Right - frame.Left));
        int y = (int)Math.Round((centerY - frame.Top) * height / Math.Max(1.0, frame.Bottom - frame.Top));
        return new Point { X = Math.Max(0, Math.Min(width - 1, x)), Y = Math.Max(0, Math.Min(height - 1, y)) };
    }
    // Standard native edit and button controls can accept window messages without
    // activating the app. Other UI Automation providers may activate on Invoke
    // or SetValue, so strict mode stops when no supported native control exists.
    private static bool SupportsStrictBackground(AutomationElement.AutomationElementInformation info)
    {
        if (info.ControlType != ControlType.Edit && info.ControlType != ControlType.Button &&
            info.ControlType != ControlType.CheckBox && info.ControlType != ControlType.RadioButton) return false;
        if (info.NativeWindowHandle == 0) return false;
        IntPtr control = new IntPtr(info.NativeWindowHandle);
        StringBuilder className = new StringBuilder(256);
        GetClassName(control, className, className.Capacity);
        string name = className.ToString().ToLowerInvariant();
        if (info.ControlType == ControlType.Edit) return name == "edit" || name.StartsWith("windowsforms10.edit.");
        if (info.ControlType == ControlType.Button || info.ControlType == ControlType.CheckBox || info.ControlType == ControlType.RadioButton)
            return (name == "button" || name.StartsWith("windowsforms10.button.")) && GetParent(control) != IntPtr.Zero && GetDlgCtrlID(control) != 0;
        return false;
    }
    private static void RunBackgroundAccessible(DesktopAction action)
    {
        AutomationElement element = FindAccessible(action);
        int raw = element.Current.NativeWindowHandle;
        if (raw == 0) throw new InvalidOperationException("This control has no background window handle. Turn off strict background control to continue.");
        IntPtr control = new IntPtr(raw);
        if (!IsWindow(control) || !BelongsToTarget(control))
            throw new InvalidOperationException("The background control no longer belongs to the selected app.");
        StringBuilder className = new StringBuilder(256);
        GetClassName(control, className, className.Capacity);
        string name = className.ToString().ToLowerInvariant();
        IntPtr result, sent;
        if (action.type == "uia_type" && element.Current.ControlType == ControlType.Edit &&
            (name == "edit" || name.StartsWith("windowsforms10.edit.")))
        {
            sent = SendMessageTimeout(control, 0x000C, IntPtr.Zero, action.text, 2, 1000, out result);
        }
        else if (action.type == "uia_click" && (name == "button" || name.StartsWith("windowsforms10.button.")) &&
            (element.Current.ControlType == ControlType.Button || element.Current.ControlType == ControlType.CheckBox ||
             element.Current.ControlType == ControlType.RadioButton))
        {
            IntPtr parent = GetParent(control);
            int id = GetDlgCtrlID(control);
            if (parent == IntPtr.Zero || id == 0) throw new InvalidOperationException("The background button has no usable parent.");
            sent = SendMessageTimeout(control, 0x00F5, IntPtr.Zero, IntPtr.Zero, 2, 1000, out result);
        }
        else throw new InvalidOperationException("This control does not support strict background input. Turn off strict background control to continue.");
        if (sent == IntPtr.Zero) throw new InvalidOperationException("The background control did not respond. Inspect its current state.");
    }

    private static void InvokeAccessible(DesktopAction action)
    {
        AutomationElement element = FindAccessible(action);
        object pattern;
        if (element.TryGetCurrentPattern(InvokePattern.Pattern, out pattern))
            ((InvokePattern)pattern).Invoke();
        else if (element.TryGetCurrentPattern(TogglePattern.Pattern, out pattern))
            ((TogglePattern)pattern).Toggle();
        else if (element.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pattern))
            ((SelectionItemPattern)pattern).Select();
        else if (element.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out pattern))
        {
            ExpandCollapsePattern expansion = (ExpandCollapsePattern)pattern;
            if (expansion.Current.ExpandCollapseState == ExpandCollapseState.Collapsed) expansion.Expand();
            else if (expansion.Current.ExpandCollapseState == ExpandCollapseState.Expanded) expansion.Collapse();
            else throw new InvalidOperationException("The selected control cannot be expanded or collapsed.");
        }
        else
        {
            if (strictBackground) throw new InvalidOperationException("This control does not support background activation. Turn off strict background control to continue.");
            // Some Chromium and Electron controls expose a name and bounds but
            // no InvokePattern. Use the verified bounds after foregrounding the
            // selected window so ordinary native input can activate the target.
            Point point = AccessiblePreviewPoint(element);
            Run(new DesktopAction { type = "click", x = point.X, y = point.Y });
            return;
        }
        Thread.Sleep(35);
    }
    private static void SetAccessibleValue(DesktopAction action)
    {
        AutomationElement element = FindAccessible(action);
        object pattern;
        if (element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern))
        {
            ValuePattern value = (ValuePattern)pattern;
            if (value.Current.IsReadOnly) throw new InvalidOperationException("The selected field is read-only.");
            value.SetValue(action.text);
            return;
        }
        if (strictBackground) throw new InvalidOperationException("This field does not support background editing. Turn off strict background control to continue.");
        // Chromium controls may expose accessible bounds without ValuePattern.
        // Click only the verified field, then replace its contents in the
        // selected window. This may bring that window to the foreground.
        if (element.Current.ControlType != ControlType.Edit)
            throw new InvalidOperationException("The selected control is not an editable text field.");
        Point point = AccessiblePreviewPoint(element);
        Run(new DesktopAction { type = "click", x = point.X, y = point.Y });
        PressKey("CTRL+A");
        TypeText(action.text);
        Thread.Sleep(35);
    }
    private static void SelectAccessibleText(DesktopAction action)
    {
        if (String.IsNullOrEmpty(action.text) || action.text.Length > 500 || action.text.IndexOf('\0') >= 0)
            throw new InvalidOperationException("Provide up to 500 characters of exact text to select.");
        AutomationElement element = FindAccessible(action);
        object pattern;
        if (!element.TryGetCurrentPattern(TextPattern.Pattern, out pattern))
            throw new InvalidOperationException("This control does not expose text selection. Use a keyboard shortcut or select it manually.");
        TextPattern text = (TextPattern)pattern;
        if (text.SupportedTextSelection == SupportedTextSelection.None)
            throw new InvalidOperationException("This control does not support text selection.");
        TextPatternRange document = text.DocumentRange;
        TextPatternRange match = document.FindText(action.text, false, false);
        if (match == null) throw new InvalidOperationException("The exact text was not found in this control. Capture a fresh preview.");
        TextPatternRange remaining = document.Clone();
        remaining.MoveEndpointByRange(TextPatternRangeEndpoint.Start, match, TextPatternRangeEndpoint.Start);
        remaining.MoveEndpointByUnit(TextPatternRangeEndpoint.Start, TextUnit.Character, 1);
        if (remaining.FindText(action.text, false, false) != null)
            throw new InvalidOperationException("The text occurs more than once. Select a longer unique phrase.");
        CheckCancelled();
        match.Select();
        TextPatternRange[] selected = text.GetSelection();
        if (selected == null || selected.Length != 1 || selected[0].GetText(501) != action.text)
            throw new InvalidOperationException("The text selection could not be verified. Inspect the app before continuing.");
    }
    private static void ScrollAccessible(DesktopAction action)
    {
        if (action.amount < 1 || action.amount > 4) throw new InvalidOperationException("Unsupported scroll amount.");
        bool vertical = action.direction == "up" || action.direction == "down";
        bool horizontal = action.direction == "left" || action.direction == "right";
        if (!vertical && !horizontal) throw new InvalidOperationException("Unsupported scroll direction.");
        AutomationElement element = FindAccessible(action);
        object pattern;
        if (!element.TryGetCurrentPattern(ScrollPattern.Pattern, out pattern))
            throw new InvalidOperationException("This control does not expose scrolling. Use a visible scroll gesture instead.");
        ScrollPattern scroll = (ScrollPattern)pattern;
        var before = scroll.Current;
        if ((vertical && !before.VerticallyScrollable) || (horizontal && !before.HorizontallyScrollable))
            throw new InvalidOperationException("This control cannot scroll in that direction.");
        double initialPosition = vertical ? before.VerticalScrollPercent : before.HorizontalScrollPercent;
        ScrollAmount step = action.direction == "up" || action.direction == "left" ? ScrollAmount.SmallDecrement : ScrollAmount.SmallIncrement;
        CheckCancelled();
        for (int i = 0; i < action.amount; i++)
        {
            CheckCancelled();
            scroll.Scroll(horizontal ? step : ScrollAmount.NoAmount, vertical ? step : ScrollAmount.NoAmount);
        }
        Thread.Sleep(80);
        var after = scroll.Current;
        if (Math.Abs((vertical ? after.VerticalScrollPercent : after.HorizontalScrollPercent) -
            initialPosition) < 0.001)
            throw new InvalidOperationException("The scroll position did not change. The control may be at its limit.");
    }
    private static bool HasDetail(Bitmap image)
    {
        Color first = image.GetPixel(0, 0);
        for (int y = 0; y < 24; y++)
            for (int x = 0; x < 32; x++)
            {
                Color pixel = image.GetPixel(x * (image.Width - 1) / 31, y * (image.Height - 1) / 23);
                if (Math.Abs(pixel.R - first.R) + Math.Abs(pixel.G - first.G) + Math.Abs(pixel.B - first.B) > 12) return true;
            }
        return false;
    }
    private static void ListElements(IntPtr window, Rect frame, int imageWidth, int imageHeight)
    {
        if (window == IntPtr.Zero || frame.Right <= frame.Left || frame.Bottom <= frame.Top || imageWidth < 1 || imageHeight < 1)
            throw new InvalidOperationException("No usable window for accessibility labels.");
        AutomationElement root = AutomationElement.FromHandle(window);
        if (root == null) throw new InvalidOperationException("No accessibility tree available.");
        List<ElementHint> hints = new List<ElementHint>();
        Queue<AutomationElement> pending = new Queue<AutomationElement>();
        Console.OutputEncoding = new UTF8Encoding(false);
        CacheRequest cache = new CacheRequest();
        cache.TreeScope = TreeScope.Element;
        cache.Add(AutomationElement.NameProperty);
        cache.Add(AutomationElement.BoundingRectangleProperty);
        cache.Add(AutomationElement.IsOffscreenProperty);
        cache.Add(AutomationElement.IsPasswordProperty);
        cache.Add(AutomationElement.ControlTypeProperty);
        cache.Add(AutomationElement.IsEnabledProperty);
        cache.Add(AutomationElement.AutomationIdProperty);
        cache.Add(AutomationElement.HelpTextProperty);
        cache.Add(AutomationElement.NativeWindowHandleProperty);
        pending.Enqueue(root.GetUpdatedCache(cache));
        JavaScriptSerializer serializer = new JavaScriptSerializer();
        TreeWalker walker = TreeWalker.ControlViewWalker;
        for (int visited = 0; pending.Count > 0 && visited < 160 && hints.Count < 60; visited++)
        {
            AutomationElement element = pending.Dequeue();
            try
            {
                AutomationElement.AutomationElementInformation info = element.Cached;
                System.Windows.Rect bounds = info.BoundingRectangle;
                string name = (info.Name ?? "").Trim();
                if (!info.IsOffscreen && !info.IsPassword && info.IsEnabled && name.Length > 0 && !bounds.IsEmpty &&
                    bounds.Left >= frame.Left && bounds.Top >= frame.Top && bounds.Right <= frame.Right && bounds.Bottom <= frame.Bottom)
                {
                    int x = (int)Math.Floor((bounds.Left - frame.Left) * imageWidth / (frame.Right - frame.Left));
                    int y = (int)Math.Floor((bounds.Top - frame.Top) * imageHeight / (frame.Bottom - frame.Top));
                    int w = Math.Max(1, (int)Math.Ceiling(bounds.Width * imageWidth / (frame.Right - frame.Left)));
                    int h = Math.Max(1, (int)Math.Ceiling(bounds.Height * imageHeight / (frame.Bottom - frame.Top)));
                    hints.Add(new ElementHint { id = hints.Count, name = name.Length > 160 ? name.Substring(0, 160) : name,
                        role = info.ControlType.ProgrammaticName.Replace("ControlType.", ""),
                        enabled = info.IsEnabled, strictBackgroundSupported = SupportsStrictBackground(info),
                        automationId = (info.AutomationId ?? "").Substring(0, Math.Min(100, (info.AutomationId ?? "").Length)),
                        help = (info.HelpText ?? "").Substring(0, Math.Min(160, (info.HelpText ?? "").Length)),
                        x = x, y = y, width = w, height = h });
                    // Stream useful labels immediately so a slow tree can return a partial result.
                    Console.WriteLine(serializer.Serialize(hints[hints.Count - 1]));
                    Console.Out.Flush();
                }
                AutomationElement child = walker.GetFirstChild(element, cache);
                for (int count = 0; child != null && count < 100 && pending.Count < 250; count++)
                {
                    pending.Enqueue(child);
                    child = walker.GetNextSibling(child, cache);
                }
            }
            catch (ElementNotAvailableException) { }
            catch (InvalidOperationException) { }
        }
    }
    private static void CaptureWindow(string value)
    {
        long handle;
        if (!Int64.TryParse(value, out handle) || handle <= 0) throw new InvalidOperationException("Invalid window.");
        target = new IntPtr(handle);
        if (!IsWindow(target) || !IsWindowVisible(target) || IsIconic(target))
            throw new InvalidOperationException("Restore the selected window before capturing it.");
        Rect outer;
        if (!GetWindowRect(target, out outer)) throw new InvalidOperationException("The window has no bounds.");
        int w = outer.Right - outer.Left, h = outer.Bottom - outer.Top;
        if (w < 2 || h < 2 || w > 8192 || h > 8192 || (long)w * h > 32000000)
            throw new InvalidOperationException("The window size is unsupported.");
        using (Bitmap original = new Bitmap(w, h, PixelFormat.Format24bppRgb))
        {
            bool rendered = false;
            foreach (uint flags in new uint[] { 2, 0 })
            {
                using (Graphics graphics = Graphics.FromImage(original))
                {
                    graphics.Clear(Color.Black);
                    IntPtr dc = graphics.GetHdc();
                    try { rendered = PrintWindow(target, dc, flags); }
                    finally { graphics.ReleaseHdc(dc); }
                }
                if (rendered && HasDetail(original)) break;
                rendered = false;
            }
            if (!rendered) throw new InvalidOperationException("The selected app did not provide a window image.");
            Rect frame = Bounds();
            int left = Math.Max(0, frame.Left - outer.Left), top = Math.Max(0, frame.Top - outer.Top);
            int right = Math.Min(w, frame.Right - outer.Left), bottom = Math.Min(h, frame.Bottom - outer.Top);
            Rectangle crop = right > left && bottom > top ? Rectangle.FromLTRB(left, top, right, bottom) : new Rectangle(0, 0, w, h);
            using (Bitmap cropped = original.Clone(crop, PixelFormat.Format24bppRgb))
            {
                double scale = Math.Min(1, Math.Min(1280.0 / cropped.Width, 800.0 / cropped.Height));
                int outWidth = Math.Max(1, (int)Math.Round(cropped.Width * scale));
                int outHeight = Math.Max(1, (int)Math.Round(cropped.Height * scale));
                using (Bitmap output = new Bitmap(outWidth, outHeight, PixelFormat.Format24bppRgb))
                {
                    using (Graphics graphics = Graphics.FromImage(output))
                    {
                        graphics.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                        graphics.DrawImage(cropped, 0, 0, outWidth, outHeight);
                    }
                    output.Save(Console.OpenStandardOutput(), ImageFormat.Png);
                }
            }
        }
    }
    private static void WriteWorkflowEvent(string type, AutomationElement element)
    {
        try
        {
            if (element == null) return;
            AutomationElement.AutomationElementInformation current = element.Current;
            if (!current.IsEnabled) return;
            if (current.IsPassword) { ResetWorkflowEventDebounce(); return; }
            string name = (current.Name ?? "").Trim();
            string role = current.ControlType.ProgrammaticName.Replace("ControlType.", "");
            string automationId = current.AutomationId ?? "";
            if (name.Length == 0 || name.Length > 160) return;
            if (SensitiveWorkflowLabel.IsMatch(name) || SensitiveWorkflowLabel.IsMatch(automationId)) { ResetWorkflowEventDebounce(); return; }
            if (type == "field")
            {
                object valuePattern;
                if (role != "Edit" || !element.TryGetCurrentPattern(ValuePattern.Pattern, out valuePattern)) return;
                string currentValue = ((ValuePattern)valuePattern).Current.Value ?? "";
                bool labelContainsValue = currentValue.Length > 0 && (String.Equals(name, currentValue, StringComparison.OrdinalIgnoreCase) ||
                    (currentValue.Length >= 3 && name.IndexOf(currentValue, StringComparison.OrdinalIgnoreCase) >= 0));
                bool idContainsValue = currentValue.Length > 0 && (String.Equals(automationId, currentValue, StringComparison.OrdinalIgnoreCase) ||
                    (currentValue.Length >= 3 && automationId.IndexOf(currentValue, StringComparison.OrdinalIgnoreCase) >= 0));
                if (labelContainsValue) name = "Text field";
                if (idContainsValue) automationId = "";
                if (name == "Text field" && automationId.Length == 0) return;
            }
            if (type == "click" && !WorkflowClickRoles.Contains(role)) return;
            string identity = type + "|" + role + "|" + automationId + "|" + name;
            lock (WorkflowRecordLock)
            {
                DateTime now = DateTime.UtcNow;
                if (identity == LastWorkflowEvent && (now - LastWorkflowEventAt).TotalMilliseconds < 650) return;
                LastWorkflowEvent = identity;
                LastWorkflowEventAt = now;
                if (WorkflowEventCount >= 40)
                {
                    if (!WorkflowLimitReported)
                    {
                        WorkflowLimitReported = true;
                        Console.WriteLine("{\"limit\":true}");
                        Console.Out.Flush();
                    }
                    return;
                }
                WorkflowEventCount++;
                Dictionary<string, object> value = new Dictionary<string, object> {
                    { "type", type }, { "name", name }, { "role", role }, { "automationId", automationId }
                };
                Console.WriteLine(new JavaScriptSerializer().Serialize(value));
                Console.Out.Flush();
            }
        }
        catch (ElementNotAvailableException) { }
        catch (InvalidOperationException) { }
        catch (Exception) { }
    }
    private static void RecordWindow(string handleText)
    {
        long handle;
        if (!Int64.TryParse(handleText, out handle) || handle <= 0) throw new InvalidOperationException("Invalid workflow recording window.");
        target = new IntPtr(handle);
        if (!IsWindow(target)) throw new InvalidOperationException("The selected app window is no longer available.");
        AutomationElement root = AutomationElement.FromHandle(target);
        if (root == null) throw new InvalidOperationException("The selected app does not expose Windows accessibility events.");
        WorkflowEventCount = 0;
        WorkflowLimitReported = false;
        LastWorkflowEvent = "";
        AutomationEventHandler invoked = delegate(object sender, AutomationEventArgs args)
        {
            WriteWorkflowEvent("click", sender as AutomationElement);
        };
        AutomationPropertyChangedEventHandler changed = delegate(object sender, AutomationPropertyChangedEventArgs args)
        {
            if (args.Property == ValuePattern.ValueProperty) WriteWorkflowEvent("field", sender as AutomationElement);
            else if (args.Property == TogglePattern.ToggleStateProperty || args.Property == SelectionItemPattern.IsSelectedProperty)
                WriteWorkflowEvent("click", sender as AutomationElement);
            else if (args.Property == AutomationElement.HasKeyboardFocusProperty && Object.Equals(args.NewValue, true))
                WriteWorkflowEvent("click", sender as AutomationElement);
        };
        Automation.AddAutomationEventHandler(InvokePattern.InvokedEvent, root, TreeScope.Descendants, invoked);
        Automation.AddAutomationPropertyChangedEventHandler(root, TreeScope.Descendants, changed,
            ValuePattern.ValueProperty, TogglePattern.ToggleStateProperty, SelectionItemPattern.IsSelectedProperty,
            AutomationElement.HasKeyboardFocusProperty);
        try
        {
            Console.WriteLine("{\"ready\":true}");
            Console.Out.Flush();
            string command;
            while ((command = Console.In.ReadLine()) != null && command != "stop") { }
            Console.WriteLine("{\"done\":true}");
            Console.Out.Flush();
        }
        finally
        {
            Automation.RemoveAutomationEventHandler(InvokePattern.InvokedEvent, root, invoked);
            Automation.RemoveAutomationPropertyChangedEventHandler(root, changed);
        }
    }
    private static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.SetError(new StreamWriter(Console.OpenStandardError(), new UTF8Encoding(false)) { AutoFlush = true });
        try
        {
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
            if (args.Length == 2 && args[0] == "--bounds")
            {
                target = new IntPtr(Int64.Parse(args[1]));
                Rect rect = Bounds();
                Console.WriteLine("{\"left\":" + rect.Left + ",\"top\":" + rect.Top + ",\"width\":" + (rect.Right - rect.Left) + ",\"height\":" + (rect.Bottom - rect.Top) + "}");
                return 0;
            }
            if (args.Length == 2 && args[0] == "--capture") { CaptureWindow(args[1]); return 0; }
            if (args.Length == 2 && args[0] == "--record-window")
            {
                Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true });
                RecordWindow(args[1]);
                return 0;
            }
            if (args.Length == 4 && args[0] == "--elements-window")
            {
                target = new IntPtr(Int64.Parse(args[1]));
                ListElements(target, Bounds(), Int32.Parse(args[2]), Int32.Parse(args[3]));
                return 0;
            }
            if (args.Length == 7 && args[0] == "--elements-screen")
            {
                int left = Int32.Parse(args[1]), top = Int32.Parse(args[2]);
                Rect frame = new Rect { Left = left, Top = top, Right = checked(left + Int32.Parse(args[3])), Bottom = checked(top + Int32.Parse(args[4])) };
                ListElements(GetForegroundWindow(), frame, Int32.Parse(args[5]), Int32.Parse(args[6]));
                return 0;
            }
            Console.SetIn(new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)));
            Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true });
            JavaScriptSerializer serializer = new JavaScriptSerializer();
            serializer.MaxJsonLength = 2000000;
            // The first line contains the job. A later cancel line interrupts
            // input between chunks while allowing held mouse buttons to release.
            DesktopJob job = serializer.Deserialize<DesktopJob>(Console.In.ReadLine());
            Thread cancellationReader = new Thread(delegate()
            {
                try
                {
                    string command;
                    while ((command = Console.In.ReadLine()) != null)
                        if (command == "cancel") { cancelled = true; break; }
                }
                catch { }
            });
            cancellationReader.IsBackground = true;
            cancellationReader.Start();
            long handle = 0;
            if (job == null || job.width < 1 || job.height < 1 || job.width > 16384 || job.height > 16384 ||
                job.actions == null || job.actions.Length < 1 || job.actions.Length > 10)
                throw new InvalidOperationException("Invalid desktop action request.");
            fullDesktop = job.fullDesktop;
            backgroundControl = job.backgroundControl && !job.fullDesktop;
            strictBackground = job.strictBackground && backgroundControl;
            width = job.width; height = job.height;
            if (fullDesktop)
            {
                if (job.screenWidth < 1 || job.screenHeight < 1 || job.screenWidth > 16384 || job.screenHeight > 16384)
                    throw new InvalidOperationException("Invalid selected display bounds.");
                desktopBounds = new Rect {
                    Left = job.screenLeft, Top = job.screenTop,
                    Right = checked(job.screenLeft + job.screenWidth),
                    Bottom = checked(job.screenTop + job.screenHeight)
                };
                target = IntPtr.Zero;
            }
            else
            {
                if (!Int64.TryParse(job.windowHandle, out handle) || handle <= 0)
                    throw new InvalidOperationException("Invalid window action request.");
                target = new IntPtr(handle);
            }
            IntPtr foregroundBefore = strictBackground ? GetForegroundWindow() : IntPtr.Zero;
            bool firstAction = true;
            for (int actionIndex = 0; actionIndex < job.actions.Length; actionIndex++)
            {
                DesktopAction action = job.actions[actionIndex];
                Run(action);
                if (strictBackground)
                {
                    IntPtr foregroundAfter = GetForegroundWindow();
                    if (foregroundAfter != foregroundBefore)
                        throw new InvalidOperationException(String.Format("Foreground changed during strict background input (before 0x{0:X}, after 0x{1:X}, target 0x{2:X}). Inspect the result before continuing.", foregroundBefore.ToInt64(), foregroundAfter.ToInt64(), target.ToInt64()));
                }
                if (firstAction && job.reportProgress) { Console.WriteLine("first"); Console.Out.Flush(); }
                firstAction = false;
                if (job.reportActionProgress) { Console.WriteLine("action:" + (actionIndex + 1)); Console.Out.Flush(); }
            }
            Console.WriteLine("ok");
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
