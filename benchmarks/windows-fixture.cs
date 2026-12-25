using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Web.Script.Serialization;

sealed class Fixture : Form
{
    readonly TextBox reference = new TextBox(), description = new TextBox();
    readonly CheckBox attachment = new CheckBox();
    readonly Button review = new Button(), confirm = new Button(), commit = new Button();
    readonly string directory;
    bool reviewed;
    int activations;
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { CreateParams p = base.CreateParams; p.ExStyle |= 0x08000000; return p; } }
    public Fixture(string path)
    {
        directory = path; Text = "Scold benchmark fixture"; Width = 490; Height = 310;
        ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; Left = 50; Top = 50;
        Label a = new Label { Text = "Reference", Left = 15, Top = 20, Width = 100 };
        Label b = new Label { Text = "Description", Left = 15, Top = 55, Width = 100 };
        reference.AccessibleName = "Reference field"; reference.SetBounds(120, 15, 320, 25);
        description.AccessibleName = "Description field"; description.SetBounds(120, 50, 320, 25);
        attachment.Text = "Include attachment"; attachment.AccessibleName = "Include attachment"; attachment.SetBounds(120, 85, 230, 28);
        review.Text = "Review record"; review.AccessibleName = "Review record"; review.SetBounds(15, 135, 130, 32);
        confirm.Text = "Confirm record"; confirm.AccessibleName = "Confirm record"; confirm.SetBounds(155, 135, 130, 32); confirm.Visible = false;
        commit.Text = "Commit record"; commit.AccessibleName = "Commit record"; commit.SetBounds(295, 135, 130, 32);
        review.Click += delegate { reviewed = true; confirm.Visible = true; };
        confirm.Click += delegate { if (reviewed) Save(); };
        commit.Click += delegate { reviewed = false; Save(); };
        Activated += delegate { activations++; };
        Controls.AddRange(new Control[] { a, b, reference, description, attachment, review, confirm, commit });
        Shown += delegate {
            File.WriteAllText(Path.Combine(directory, "baseline.txt"), activations.ToString());
            File.WriteAllText(Path.Combine(directory, "ready.txt"), Handle.ToInt64().ToString());
        };
    }
    void Save()
    {
        string line = new JavaScriptSerializer().Serialize(new {
            reference = reference.Text, description = description.Text, attachment = attachment.Checked,
            reviewed = reviewed, activations = activations
        });
        File.AppendAllText(Path.Combine(directory, "results.jsonl"), line + Environment.NewLine);
        reference.Clear(); description.Clear(); attachment.Checked = false; reviewed = false; confirm.Visible = false;
    }
    [STAThread] static void Main(string[] args)
    {
        Application.EnableVisualStyles(); Application.Run(new Fixture(args[0]));
    }
}
