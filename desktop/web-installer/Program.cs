using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace PrintShopWebInstaller
{
    internal static class Program
    {
        private const string LatestReleaseApi = "https://api.github.com/repos/dhyeystores/xerox/releases/latest";

        [STAThread]
        static void Main()
        {
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm());
        }

        private class InstallerForm : Form
        {
            private readonly Label _titleLabel;
            private readonly Label _statusLabel;
            private readonly ProgressBar _progressBar;
            private readonly Button _retryButton;

            public InstallerForm()
            {
                Text = "PrintShop Manager Installer";
                ClientSize = new Size(440, 165);
                FormBorderStyle = FormBorderStyle.FixedDialog;
                MaximizeBox = false;
                StartPosition = FormStartPosition.CenterScreen;
                BackColor = Color.White;

                _titleLabel = new Label
                {
                    Text = "Installing PrintShop Manager",
                    Font = new Font("Segoe UI", 12f, FontStyle.Bold),
                    Location = new Point(22, 18),
                    AutoSize = true
                };

                _statusLabel = new Label
                {
                    Text = "Checking latest release...",
                    Font = new Font("Segoe UI", 9.5f),
                    ForeColor = Color.FromArgb(75, 85, 99),
                    Location = new Point(24, 52),
                    Size = new Size(390, 24)
                };

                _progressBar = new ProgressBar
                {
                    Location = new Point(24, 84),
                    Size = new Size(390, 22),
                    Style = ProgressBarStyle.Marquee
                };

                _retryButton = new Button
                {
                    Text = "Retry",
                    Location = new Point(324, 120),
                    Size = new Size(90, 28),
                    Visible = false
                };
                _retryButton.Click += (s, e) => StartInstall();

                Controls.Add(_titleLabel);
                Controls.Add(_statusLabel);
                Controls.Add(_progressBar);
                Controls.Add(_retryButton);

                Shown += (s, e) => StartInstall();
            }

            private async void StartInstall()
            {
                _retryButton.Visible = false;
                _progressBar.Style = ProgressBarStyle.Marquee;
                _statusLabel.Text = "Checking latest release on GitHub...";

                try
                {
                    var asset = await Task.Run(() => FetchLatestSetupAsset());
                    _progressBar.Style = ProgressBarStyle.Continuous;
                    _progressBar.Value = 0;

                    string tempExe = Path.Combine(Path.GetTempPath(), "PrintShop-Manager-Setup.exe");
                    if (File.Exists(tempExe)) File.Delete(tempExe);

                    using (var wc = new WebClient())
                    {
                        wc.Headers.Add("User-Agent", "PrintShop-WebInstaller");
                        wc.DownloadProgressChanged += (s, ev) =>
                        {
                            double mbGot = ev.BytesReceived / (1024.0 * 1024.0);
                            double mbTotal = ev.TotalBytesToReceive / (1024.0 * 1024.0);
                            _progressBar.Value = Math.Min(100, Math.Max(0, ev.ProgressPercentage));
                            _statusLabel.Text = mbTotal > 0
                                ? string.Format("Downloading {0}: {1:0.0} / {2:0.0} MB ({3}%)", asset.Version, mbGot, mbTotal, ev.ProgressPercentage)
                                : string.Format("Downloading {0}: {1:0.0} MB...", asset.Version, mbGot);
                        };
                        await wc.DownloadFileTaskAsync(new Uri(asset.Url), tempExe);
                    }

                    _statusLabel.Text = "Launching PrintShop Manager Setup...";
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = tempExe,
                        UseShellExecute = true
                    });
                    Application.Exit();
                }
                catch (Exception ex)
                {
                    _progressBar.Style = ProgressBarStyle.Continuous;
                    _progressBar.Value = 0;
                    _statusLabel.Text = "Error: " + ex.Message;
                    _retryButton.Visible = true;
                }
            }

            private class ReleaseAsset
            {
                public string Version;
                public string Url;
            }

            private static ReleaseAsset FetchLatestSetupAsset()
            {
                using (var wc = new WebClient())
                {
                    wc.Headers.Add("User-Agent", "PrintShop-WebInstaller");
                    string json = wc.DownloadString(LatestReleaseApi);
                    var ser = new JavaScriptSerializer();
                    var root = ser.Deserialize<Dictionary<string, object>>(json);
                    string tag = root.ContainsKey("tag_name") ? Convert.ToString(root["tag_name"]) : "";
                    var assets = root["assets"] as ArrayList;
                    if (assets != null)
                    {
                        foreach (Dictionary<string, object> a in assets)
                        {
                            string name = Convert.ToString(a["name"]);
                            string normalized = name.Replace('.', ' ').Replace('-', ' ').Replace('_', ' ');
                            if (normalized.IndexOf("Setup", StringComparison.OrdinalIgnoreCase) >= 0
                                && name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)
                                && !name.Equals("PrintShop-Installer.exe", StringComparison.OrdinalIgnoreCase))
                            {
                                return new ReleaseAsset
                                {
                                    Version = tag,
                                    Url = Convert.ToString(a["browser_download_url"])
                                };
                            }
                        }
                    }
                }
                throw new Exception("Setup .exe not found in latest GitHub release.");
            }
        }
    }
}
