using System;
using System.Globalization;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Text;
using System.Threading;

internal static class FluffyVoice
{
    private static readonly object OutputLock = new object();

    private static string Quote(string value)
    {
        StringBuilder result = new StringBuilder("\"");
        foreach (char ch in value ?? "")
        {
            if (ch == '\\' || ch == '"') result.Append('\\').Append(ch);
            else if (ch < 32) result.Append("\\u").Append(((int)ch).ToString("x4"));
            else result.Append(ch);
        }
        return result.Append('"').ToString();
    }

    private static void Emit(string type, string text)
    {
        lock (OutputLock)
        {
            Console.WriteLine("{\"type\":" + Quote(type) + ",\"text\":" + Quote(text) + ",\"message\":" + Quote(text) + "}");
            Console.Out.Flush();
        }
    }

    private static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.InputEncoding = new UTF8Encoding(false);
        try
        {
            if (args.Length > 0 && args[0] == "--speak")
            {
                string text = Console.In.ReadToEnd();
                if (text.Length > 8000) text = text.Substring(0, 8000);
                using (SpeechSynthesizer speaker = new SpeechSynthesizer())
                {
                    speaker.SetOutputToDefaultAudioDevice();
                    speaker.Speak(text);
                }
                return 0;
            }
            string language = args.Length > 0 ? args[0] : "en-US";
            string prefix = language.Split('-')[0];
            RecognizerInfo selected = null;
            foreach (RecognizerInfo item in SpeechRecognitionEngine.InstalledRecognizers())
            {
                if (String.Equals(item.Culture.Name, language, StringComparison.OrdinalIgnoreCase)) { selected = item; break; }
                if (selected == null && String.Equals(item.Culture.TwoLetterISOLanguageName, prefix, StringComparison.OrdinalIgnoreCase)) selected = item;
            }
            if (selected == null) { Emit("fatal", "No matching Windows speech recognition language is installed."); return 1; }
            using (ManualResetEvent finished = new ManualResetEvent(false))
            using (SpeechRecognitionEngine recognizer = new SpeechRecognitionEngine(selected))
            {
                recognizer.LoadGrammar(new DictationGrammar());
                recognizer.SetInputToDefaultAudioDevice();
                recognizer.SpeechHypothesized += delegate(object sender, SpeechHypothesizedEventArgs e) { if (e.Result != null) Emit("partial", e.Result.Text); };
                recognizer.SpeechRecognized += delegate(object sender, SpeechRecognizedEventArgs e) { if (e.Result != null) Emit("final", e.Result.Text); };
                recognizer.RecognizeCompleted += delegate(object sender, RecognizeCompletedEventArgs e) {
                    if (e.Error != null) Emit("error", e.Error.Message);
                    finished.Set();
                };
                recognizer.RecognizeAsync(RecognizeMode.Multiple);
                Emit("ready", selected.Culture.Name);
                finished.WaitOne();
            }
            return 0;
        }
        catch (Exception error)
        {
            Emit("error", error.Message);
            return 1;
        }
    }
}
