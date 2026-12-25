using System;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Automation;
using System.Windows.Interop;
using System.Web.Script.Serialization;

sealed class Fixture : Window
{
    readonly TextBox reference = new TextBox(), description = new TextBox();
    readonly CheckBox attachment = new CheckBox();
    readonly Button review = new Button(), confirm = new Button(), commit = new Button();
    readonly string directory;
    bool reviewed;
    int activations;
    readonly Canvas canvas = new Canvas();
    void WriteState(string step)
    {
        File.WriteAllText(Path.Combine(directory, "state.json"), new JavaScriptSerializer().Serialize(new {
            step = step, reference = reference.Text, description = description.Text,
            attachment = attachment.IsChecked == true, reviewed = reviewed, activations = activations
        }));
    }
    void Place(FrameworkElement item, string name, int x, int y, int w, int h)
    {
        if (name != null) AutomationProperties.SetName(item, name);
        item.Width = w; item.Height = h; Canvas.SetLeft(item, x); Canvas.SetTop(item, y); canvas.Children.Add(item);
    }
    public Fixture(string path)
    {
        directory = path; Title = "Scold benchmark fixture"; Width = 490; Height = 310;
        ShowInTaskbar = false; ShowActivated = false; WindowStyle = WindowStyle.ToolWindow;
        WindowStartupLocation = WindowStartupLocation.Manual; Left = 50; Top = 50; Content = canvas;
        Place(new TextBlock { Text = "Reference" }, null, 15, 20, 100, 25);
        Place(new TextBlock { Text = "Description" }, null, 15, 55, 100, 25);
        Place(reference, "Reference field", 120, 15, 320, 25);
        Place(description, "Description field", 120, 50, 320, 25);
        attachment.Content = "Include attachment"; Place(attachment, "Include attachment", 120, 85, 230, 28);
        review.Content = "Review record"; Place(review, "Review record", 15, 135, 130, 32);
        confirm.Content = "Confirm record"; Place(confirm, "Confirm record", 155, 135, 130, 32); confirm.Visibility = Visibility.Collapsed;
        commit.Content = "Commit record"; Place(commit, "Commit record", 295, 135, 130, 32);
        reference.TextChanged += delegate { WriteState("reference changed"); };
        description.TextChanged += delegate { WriteState("description changed"); };
        attachment.Checked += delegate { WriteState("attachment checked"); };
        attachment.Unchecked += delegate { WriteState("attachment unchecked"); };
        review.Click += delegate { reviewed = true; confirm.Visibility = Visibility.Visible; WriteState("review clicked"); };
        confirm.Click += delegate { if (reviewed) Save(); else WriteState("confirm without review"); };
        commit.Click += delegate { reviewed = false; Save(); };
        Activated += delegate { activations++; };
        ContentRendered += delegate {
            WriteState("ready");
            File.WriteAllText(Path.Combine(directory, "baseline.txt"), activations.ToString());
            File.WriteAllText(Path.Combine(directory, "ready.txt"), new WindowInteropHelper(this).Handle.ToInt64().ToString());
        };
    }
    void Save()
    {
        string line = new JavaScriptSerializer().Serialize(new {
            reference = reference.Text, description = description.Text, attachment = attachment.IsChecked == true,
            reviewed = reviewed, activations = activations
        });
        File.AppendAllText(Path.Combine(directory, "results.jsonl"), line + Environment.NewLine);
        reference.Clear(); description.Clear(); attachment.IsChecked = false; reviewed = false; confirm.Visibility = Visibility.Collapsed;
        WriteState("saved and reset");
    }
    [STAThread] static void Main(string[] args) { new Application().Run(new Fixture(args[0])); }
}
