/* LogForge — WinForms dashboard for game log & config cleanup. */
using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

namespace LogForge
{
    public class Dashboard : Form
    {
        private readonly Settings settings;
        private TextBox gameBox, urlBox, targetsBox, subfoldersBox, bannedBox, outputBox;
        private CheckBox logsCheck, crashCheck, configCheck, deleteZipCheck;
        private NumericUpDown similarityNum;
        private Label pathStatus, endpointStatus, footerStatus;
        private Button scanBtn, runBtn;
        private static readonly Color Paper = Color.FromArgb(244, 243, 237);
        private static readonly Color Surface = Color.FromArgb(250, 249, 245);
        private static readonly Color Ink = Color.FromArgb(28, 28, 25);
        private static readonly Color Muted = Color.FromArgb(109, 108, 100);
        private static readonly Color Line = Color.FromArgb(214, 211, 200);
        private static readonly Color Accent = Color.FromArgb(179, 69, 34);

        public Dashboard()
        {
            settings = Settings.Load(LogCore.SettingsPath);
            Text = "LogForge — Logs & Config Cleaner";
            Size = new Size(980, 760);
            MinimumSize = new Size(860, 680);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Paper;
            ForeColor = Ink;
            Font = new Font("Segoe UI", 9F);
            FormBorderStyle = FormBorderStyle.Sizable;
            BuildUi();
            LoadSettings();
            Append("[LogForge 2.0.0] Ready. Protocol logforge-v1. Only files inside the selected game folder are ever touched.");
            Append("Settings file: " + LogCore.SettingsPath);
        }

        private static Label MakeLabel(string text, int x, int y, int w, bool mono, Color color)
        {
            Label l = new Label();
            l.Text = text;
            l.Location = new Point(x, y);
            l.Size = new Size(w, 16);
            l.ForeColor = color;
            l.Font = mono ? new Font("Consolas", 8.5F) : new Font("Segoe UI", 8.5F, FontStyle.Bold);
            return l;
        }

        private static TextBox MakeInput(int x, int y, int w)
        {
            TextBox t = new TextBox();
            t.Location = new Point(x, y);
            t.Size = new Size(w, 26);
            t.BorderStyle = BorderStyle.FixedSingle;
            t.BackColor = Color.White;
            t.Font = new Font("Consolas", 9.5F);
            return t;
        }

        private static Button MakeButton(string text, int x, int y, int w, int h, bool primary)
        {
            Button b = new Button();
            b.Text = text;
            b.Location = new Point(x, y);
            b.Size = new Size(w, h);
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderSize = 1;
            b.FlatAppearance.BorderColor = primary ? Ink : Line;
            b.BackColor = primary ? Ink : Surface;
            b.ForeColor = primary ? Color.White : Ink;
            b.Font = new Font("Segoe UI", 9F, primary ? FontStyle.Bold : FontStyle.Regular);
            b.Cursor = Cursors.Hand;
            return b;
        }

        private static GroupBox MakeGroup(string text, int x, int y, int w, int h)
        {
            GroupBox g = new GroupBox();
            g.Text = text;
            g.Location = new Point(x, y);
            g.Size = new Size(w, h);
            g.BackColor = Surface;
            g.ForeColor = Ink;
            g.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            g.Paint += delegate(object sender, PaintEventArgs e)
            {
                ControlPaint.DrawBorder(e.Graphics, g.ClientRectangle, Line, ButtonBorderStyle.Solid);
            };
            return g;
        }

        private void BuildUi()
        {
            Panel topRule = new Panel();
            topRule.Dock = DockStyle.Top;
            topRule.Height = 3;
            topRule.BackColor = Accent;
            Controls.Add(topRule);

            Label brand = new Label();
            brand.Text = "LOGFORGE";
            brand.Location = new Point(20, 14);
            brand.Size = new Size(150, 28);
            brand.Font = new Font("Segoe UI", 15F, FontStyle.Bold);
            Controls.Add(brand);

            Label sub = MakeLabel("GAME LOGS & CONFIG CLEANER / LOGFORGE-V1", 150, 22, 460, true, Muted);
            Controls.Add(sub);

            Label clock = MakeLabel(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"), 760, 22, 190, true, Muted);
            clock.TextAlign = ContentAlignment.MiddleRight;
            Controls.Add(clock);
            Timer t = new Timer();
            t.Interval = 1000;
            t.Tick += delegate { clock.Text = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"); };
            t.Start();

            int left = 20, width = 920;

            GroupBox g1 = MakeGroup("1  GAME FOLDER  (only this folder is ever modified)", left, 56, width, 92);
            g1.Controls.Add(MakeLabel("PATH", 12, 24, 60, true, Muted));
            gameBox = MakeInput(72, 20, 690);
            g1.Controls.Add(gameBox);
            Button browse = MakeButton("Browse...", 770, 19, 68, 28, false);
            browse.Click += BrowseGame;
            g1.Controls.Add(browse);
            Button detect = MakeButton("Auto-detect", 842, 19, 66, 28, false);
            detect.Click += DetectGame;
            g1.Controls.Add(detect);
            pathStatus = MakeLabel("", 12, 58, 880, true, Muted);
            g1.Controls.Add(pathStatus);
            Controls.Add(g1);

            GroupBox g2 = MakeGroup("2  LOGS GENERATOR WEBSITE", left, 158, width, 82);
            g2.Controls.Add(MakeLabel("URL", 12, 24, 60, true, Muted));
            urlBox = MakeInput(72, 20, 690);
            g2.Controls.Add(urlBox);
            Button check = MakeButton("Check endpoint", 770, 19, 138, 28, false);
            check.Click += CheckEndpoint;
            g2.Controls.Add(check);
            endpointStatus = MakeLabel("", 12, 54, 880, true, Muted);
            g2.Controls.Add(endpointStatus);
            Controls.Add(g2);

            GroupBox g3 = MakeGroup("3  CLEANUP RULES", left, 250, width, 228);
            logsCheck = MakeCheck("Clear logs folder (all files, including latest.log and .log.gz)", 12, 24, 440, true);
            crashCheck = MakeCheck("Clear crash-reports folder", 12, 48, 440, true);
            configCheck = MakeCheck("Delete matching config files and folders inside game folder", 12, 72, 440, true);
            deleteZipCheck = MakeCheck("Delete downloaded logs.zip after extraction", 12, 96, 440, true);
            g3.Controls.Add(logsCheck);
            g3.Controls.Add(crashCheck);
            g3.Controls.Add(configCheck);
            g3.Controls.Add(deleteZipCheck);

            g3.Controls.Add(MakeLabel("SIMILARITY THRESHOLD", 480, 24, 190, true, Muted));
            similarityNum = new NumericUpDown();
            similarityNum.Minimum = 50;
            similarityNum.Maximum = 100;
            similarityNum.Value = 70;
            similarityNum.Location = new Point(480, 42);
            similarityNum.Size = new Size(80, 26);
            similarityNum.BorderStyle = BorderStyle.FixedSingle;
            g3.Controls.Add(similarityNum);
            g3.Controls.Add(MakeLabel("%", 566, 47, 30, true, Muted));

            g3.Controls.Add(MakeLabel("CONFIG NAME TARGETS (comma separated)", 480, 76, 420, true, Muted));
            targetsBox = MakeInput(480, 94, 420);
            g3.Controls.Add(targetsBox);

            g3.Controls.Add(MakeLabel("CONFIG SUBFOLDERS (relative to game folder)", 480, 126, 420, true, Muted));
            subfoldersBox = MakeInput(480, 144, 420);
            g3.Controls.Add(subfoldersBox);

            g3.Controls.Add(MakeLabel("EXTRA FORBIDDEN LOG TERMS (whole lines deleted)", 480, 178, 420, true, Muted));
            bannedBox = MakeInput(480, 196, 420);
            g3.Controls.Add(bannedBox);
            Controls.Add(g3);

            scanBtn = MakeButton("SCAN / DRY RUN", left, 490, 180, 38, false);
            scanBtn.Click += RunDry;
            Controls.Add(scanBtn);
            runBtn = MakeButton("RUN CLEAN & INSTALL LOGS", left + 192, 490, 290, 38, true);
            runBtn.Click += RunClean;
            Controls.Add(runBtn);
            Button saveBtn = MakeButton("Save settings", left + 494, 490, 130, 38, false);
            saveBtn.Click += delegate { CollectSettings(); settings.Save(LogCore.SettingsPath); Append("Settings saved."); };
            Controls.Add(saveBtn);
            Button resetBtn = MakeButton("Reset defaults", left + 636, 490, 130, 38, false);
            resetBtn.Click += delegate
            {
                if (File.Exists(LogCore.SettingsPath)) File.Delete(LogCore.SettingsPath);
                LoadSettings();
                Append("Defaults restored.");
            };
            Controls.Add(resetBtn);
            Button exitBtn = MakeButton("Exit", left + 778, 490, 142, 38, false);
            exitBtn.Click += delegate { Close(); };
            Controls.Add(exitBtn);

            outputBox = new TextBox();
            outputBox.Multiline = true;
            outputBox.ReadOnly = true;
            outputBox.ScrollBars = ScrollBars.Both;
            outputBox.WordWrap = false;
            outputBox.BackColor = Surface;
            outputBox.BorderStyle = BorderStyle.FixedSingle;
            outputBox.Font = new Font("Consolas", 9F);
            outputBox.Location = new Point(left, 540);
            outputBox.Size = new Size(width, 160);
            Controls.Add(outputBox);

            footerStatus = MakeLabel("SAFETY: all deletions are restricted to the game folder; reparse points and paths outside it are skipped.", left, 710, width, true, Accent);
            Controls.Add(footerStatus);
        }

        private static CheckBox MakeCheck(string text, int x, int y, int w, bool checkedState)
        {
            CheckBox c = new CheckBox();
            c.Text = text;
            c.Location = new Point(x, y);
            c.Size = new Size(w, 20);
            c.Checked = checkedState;
            c.ForeColor = Ink;
            c.Font = new Font("Segoe UI", 9F);
            c.FlatStyle = FlatStyle.Flat;
            return c;
        }

        private void LoadSettings()
        {
            gameBox.Text = settings.GameFolder;
            urlBox.Text = settings.LogsUrl;
            logsCheck.Checked = settings.ClearLogs;
            crashCheck.Checked = settings.ClearCrashReports;
            configCheck.Checked = settings.ClearConfigs;
            deleteZipCheck.Checked = settings.DeleteZip;
            similarityNum.Value = settings.SimilarityPercent;
            targetsBox.Text = settings.ConfigTargets;
            subfoldersBox.Text = settings.ConfigSubfolders;
            bannedBox.Text = settings.BannedLogTerms;
            UpdatePathStatus();
        }

        private void CollectSettings()
        {
            settings.GameFolder = gameBox.Text.Trim();
            settings.LogsUrl = urlBox.Text.Trim();
            settings.ClearLogs = logsCheck.Checked;
            settings.ClearCrashReports = crashCheck.Checked;
            settings.ClearConfigs = configCheck.Checked;
            settings.DeleteZip = deleteZipCheck.Checked;
            settings.SimilarityPercent = (int)similarityNum.Value;
            settings.ConfigTargets = targetsBox.Text.Trim();
            settings.ConfigSubfolders = subfoldersBox.Text.Trim();
            settings.BannedLogTerms = bannedBox.Text.Trim();
        }

        private void UpdatePathStatus()
        {
            try
            {
                string root = LogCore.NormalizeGameRoot(gameBox.Text);
                string logs = Path.Combine(root, "logs");
                pathStatus.Text = "logs folder: " + logs + (Directory.Exists(logs) ? " [FOUND]" : " [MISSING - will be created]");
                pathStatus.ForeColor = Directory.Exists(logs) ? Muted : Accent;
            }
            catch (Exception ex)
            {
                pathStatus.Text = "PATH ERROR: " + ex.Message;
                pathStatus.ForeColor = Accent;
            }
        }

        private void Append(string line)
        {
            if (outputBox.InvokeRequired)
            {
                outputBox.BeginInvoke((Action<string>)Append, line);
                return;
            }
            outputBox.AppendText("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + line + Environment.NewLine);
            outputBox.SelectionStart = outputBox.TextLength;
            outputBox.ScrollToCaret();
        }

        private void SetBusy(bool busy)
        {
            scanBtn.Enabled = !busy;
            runBtn.Enabled = !busy;
            Cursor = busy ? Cursors.WaitCursor : Cursors.Default;
        }

        private void BrowseGame(object sender, EventArgs e)
        {
            using (FolderBrowserDialog d = new FolderBrowserDialog())
            {
                d.Description = "Select the Minecraft game folder";
                d.ShowNewFolderButton = false;
                try { d.SelectedPath = LogCore.NormalizeGameRoot(gameBox.Text); } catch { }
                if (d.ShowDialog(this) == DialogResult.OK)
                {
                    gameBox.Text = d.SelectedPath;
                    UpdatePathStatus();
                }
            }
        }

        private void DetectGame(object sender, EventArgs e)
        {
            string found = LogCore.DetectGameFolder();
            if (found == null)
            {
                Append("Auto-detect: no game folder with a logs subfolder was found. Set the path manually.");
                return;
            }
            gameBox.Text = found;
            UpdatePathStatus();
            Append("Auto-detected game folder: " + found);
        }

        private void CheckEndpoint(object sender, EventArgs e)
        {
            CollectSettings();
            endpointStatus.Text = "checking " + LogCore.ResolveManifestUrl(settings.LogsUrl) + " ...";
            string info = LogCore.FetchManifest(settings.LogsUrl);
            endpointStatus.Text = info;
            Append("Endpoint check: " + info);
        }

        private void RunDry(object sender, EventArgs e)
        {
            CollectSettings();
            try { LogCore.NormalizeGameRoot(settings.GameFolder); LogCore.ResolveZipUrl(settings.LogsUrl); }
            catch (Exception ex) { MessageBox.Show(this, ex.Message, "Invalid settings", MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            SetBusy(true);
            Append("----- DRY RUN -----");
            try { LogCore.Run(settings, true, Append); }
            catch (Exception ex) { Append("ERROR: " + ex.Message); }
            finally { SetBusy(false); }
        }

        private void RunClean(object sender, EventArgs e)
        {
            CollectSettings();
            string root;
            try { root = LogCore.NormalizeGameRoot(settings.GameFolder); LogCore.ResolveZipUrl(settings.LogsUrl); }
            catch (Exception ex) { MessageBox.Show(this, ex.Message, "Invalid settings", MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }

            int configHits = settings.ClearConfigs ? LogCore.FindConfigMatches(root, settings).Count : 0;
            string msg = "This will delete inside:\n  " + root + "\n\n" +
                         "  • logs folder contents (all files incl. latest.log)\n" +
                         (settings.ClearCrashReports ? "  • crash-reports folder contents\n" : "") +
                         (settings.ClearConfigs ? "  • " + configHits + " matching config file(s)/folder(s)\n" : "") +
                         "\nThen download " + LogCore.ResolveZipUrl(settings.LogsUrl, settings.BannedLogTerms) + " and extract into logs.\n\nContinue?";
            if (MessageBox.Show(this, msg, "Confirm cleanup", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;

            settings.Save(LogCore.SettingsPath);
            SetBusy(true);
            Append("----- RUN CLEAN & INSTALL LOGS -----");
            try { LogCore.Run(settings, false, Append); }
            catch (Exception ex) { Append("ERROR: " + ex.Message); }
            finally { SetBusy(false); }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Dashboard());
        }
    }
}
