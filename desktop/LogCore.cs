/* LogForge core — safe, game-folder-scoped cleanup and logs.zip installer. */
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace LogForge
{
    public class Settings
    {
        public string GameFolder = @"C:\Users\abhay_balyan\AppData\Roaming\.tlauncher\legacy\Minecraft\game";
        public string LogsUrl = "https://log-genertor.pages.dev/";
        public bool ClearLogs = true;
        public bool ClearCrashReports = true;
        public bool ClearConfigs = true;
        public bool DeleteZip = true;
        public int SimilarityPercent = 70;
        public string ConfigTargets = "adin, echo, combinedclient, appleskin, mousetweaks";
        public string ConfigSubfolders = "config, defaultconfigs";
        public string BannedLogTerms = "";
        public string Protocol = "logforge-v1";

        public static Settings Load(string path)
        {
            Settings s = new Settings();
            if (!File.Exists(path)) return s;
            try
            {
                foreach (string raw in File.ReadAllLines(path, Encoding.UTF8))
                {
                    string line = raw.Trim();
                    if (line.Length == 0 || line.StartsWith("#") || line.StartsWith(";")) continue;
                    int eq = line.IndexOf('=');
                    if (eq < 0) continue;
                    string k = line.Substring(0, eq).Trim().ToLowerInvariant();
                    string v = line.Substring(eq + 1).Trim();
                    bool b;
                    int n;
                    switch (k)
                    {
                        case "gamefolder": if (v.Length > 0) s.GameFolder = v; break;
                        case "logsurl": if (v.Length > 0) s.LogsUrl = v; break;
                        case "clearlogs": if (bool.TryParse(v, out b)) s.ClearLogs = b; break;
                        case "clearcrashreports": if (bool.TryParse(v, out b)) s.ClearCrashReports = b; break;
                        case "clearconfigs": if (bool.TryParse(v, out b)) s.ClearConfigs = b; break;
                        case "deletezip": if (bool.TryParse(v, out b)) s.DeleteZip = b; break;
                        case "similaritypercent": if (int.TryParse(v, out n)) s.SimilarityPercent = Math.Max(50, Math.Min(100, n)); break;
                        case "configtargets": s.ConfigTargets = v; break;
                        case "configsubfolders": s.ConfigSubfolders = v; break;
                        case "bannedlogterms": s.BannedLogTerms = v; break;
                    }
                }
            }
            catch { /* fall back to defaults */ }
            return s;
        }

        public void Save(string path)
        {
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("# LogForge settings");
            sb.AppendLine("gamefolder=" + GameFolder);
            sb.AppendLine("logsurl=" + LogsUrl);
            sb.AppendLine("clearlogs=" + ClearLogs);
            sb.AppendLine("clearcrashreports=" + ClearCrashReports);
            sb.AppendLine("clearconfigs=" + ClearConfigs);
            sb.AppendLine("deletezip=" + DeleteZip);
            sb.AppendLine("similaritypercent=" + SimilarityPercent);
            sb.AppendLine("configtargets=" + ConfigTargets);
            sb.AppendLine("configsubfolders=" + ConfigSubfolders);
            sb.AppendLine("bannedlogterms=" + BannedLogTerms);
            File.WriteAllText(path, sb.ToString(), new UTF8Encoding(false));
        }
    }

    public class CleanupReport
    {
        public int LogsDeleted;
        public int CrashDeleted;
        public int ConfigsDeleted;
        public int ZipFilesInstalled;
        public string ZipUrl;
        public string ManifestInfo = "";
        public List<string> Extracted = new List<string>();
        public List<string> ConfigMatches = new List<string>();
    }

    public static class LogCore
    {
        public static string SettingsPath
        {
            get { return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "settings.ini"); }
        }

        public static string[] SplitList(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return new string[0];
            return raw.Split(new char[] { ',', ';', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries)
                      .Select(x => x.Trim()).Where(x => x.Length > 0).ToArray();
        }

        public static string NormalizeGameRoot(string path)
        {
            if (string.IsNullOrWhiteSpace(path)) throw new ArgumentException("Game folder path is empty.");
            string full = Path.GetFullPath(path.Trim());
            if (full.Length > 3) full = full.TrimEnd('\\', '/');
            DirectoryInfo di = new DirectoryInfo(full);
            if (!di.Exists) throw new DirectoryNotFoundException("Game folder not found: " + full);
            if ((di.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("Game folder must not be a symbolic link or junction: " + full);
            return full;
        }

        public static bool IsInside(string root, string candidate)
        {
            string r = root.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
            string c;
            try { c = Path.GetFullPath(candidate); }
            catch { return false; }
            return c.StartsWith(r, StringComparison.OrdinalIgnoreCase);
        }

        public static string DetectGameFolder()
        {
            List<string> candidates = new List<string>();
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            candidates.Add(@"C:\Users\abhay_balyan\AppData\Roaming\.tlauncher\legacy\Minecraft\game");
            candidates.Add(Path.Combine(appData, @".tlauncher\legacy\Minecraft\game"));
            candidates.Add(Path.Combine(appData, @".tlauncher\Minecraft\game"));
            candidates.Add(Path.Combine(appData, ".minecraft"));
            candidates.Add(Path.Combine(local, @".tlauncher\legacy\Minecraft\game"));
            foreach (string c in candidates)
            {
                try
                {
                    if (Directory.Exists(c) && Directory.Exists(Path.Combine(c, "logs")))
                        return Path.GetFullPath(c).TrimEnd('\\', '/');
                }
                catch { }
            }
            return null;
        }

        public static string ResolveZipUrl(string baseUrl, string extraTerms)
        {
            string url = (baseUrl ?? "").Trim().TrimEnd('/');
            if (url.Length == 0) throw new ArgumentException("Logs website URL is empty.");
            if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Logs website URL must start with http:// or https://");
            int q = url.IndexOf('?');
            string path = q < 0 ? url : url.Substring(0, q);
            string query = q < 0 ? "" : url.Substring(q);
            if (!Regex.IsMatch(path, @"\.zip$", RegexOptions.IgnoreCase)) url = path + "/logs.zip" + query;
            string terms = (extraTerms ?? "").Trim();
            if (terms.Length > 0)
                url += (url.Contains("?") ? "&" : "?") + "ban=" + Uri.EscapeDataString(terms);
            return url;
        }

        public static string ResolveZipUrl(string baseUrl)
        {
            return ResolveZipUrl(baseUrl, "");
        }

        public static string ResolveManifestUrl(string baseUrl)
        {
            string url = (baseUrl ?? "").Trim().TrimEnd('/');
            int q = url.IndexOf('?');
            string path = q < 0 ? url : url.Substring(0, q);
            return path + "/manifest.json";
        }

        private static string NormalizeName(string name)
        {
            string s = (name ?? "").ToLowerInvariant();
            s = Regex.Replace(s, @"\.(json5?|toml|cfg|properties|txt|bak|jar|zip|log|gz|nbt|old)$", "");
            s = Regex.Replace(s, @"[-_ ]?v?\d+(\.\d+)*[a-z]?$", "");
            s = Regex.Replace(s, @"[^a-z0-9]", "");
            return s;
        }

        private static int Levenshtein(string a, string b)
        {
            int[,] d = new int[a.Length + 1, b.Length + 1];
            for (int i = 0; i <= a.Length; i++) d[i, 0] = i;
            for (int j = 0; j <= b.Length; j++) d[0, j] = j;
            for (int i = 1; i <= a.Length; i++)
            {
                for (int j = 1; j <= b.Length; j++)
                {
                    int cost = a[i - 1] == b[j - 1] ? 0 : 1;
                    d[i, j] = Math.Min(Math.Min(d[i - 1, j] + 1, d[i, j - 1] + 1), d[i - 1, j - 1] + cost);
                }
            }
            return d[a.Length, b.Length];
        }

        public static double Similarity(string a, string b)
        {
            string x = NormalizeName(a), y = NormalizeName(b);
            if (x.Length == 0 || y.Length == 0) return 0;
            if (x == y) return 1.0;
            double lev = 1.0 - ((double)Levenshtein(x, y) / Math.Max(x.Length, y.Length));
            double sub = 0;
            if (x.Length >= 3 && y.Contains(x)) sub = 0.72 + 0.28 * ((double)x.Length / y.Length);
            else if (y.Length >= 3 && x.Contains(y)) sub = 0.72 + 0.28 * ((double)y.Length / x.Length);
            return Math.Max(lev, sub);
        }

        public static List<string> FindConfigMatches(string gameRoot, Settings s)
        {
            string[] targets = SplitList(s.ConfigTargets);
            string[] subfolders = SplitList(s.ConfigSubfolders);
            List<string> found = new List<string>();
            foreach (string sub in subfolders)
            {
                string dir = Path.Combine(gameRoot, sub);
                if (!Directory.Exists(dir) || !IsInside(gameRoot, dir)) continue;
                foreach (string entry in Directory.EnumerateFileSystemEntries(dir, "*", SearchOption.AllDirectories))
                {
                    if (!IsInside(gameRoot, entry)) continue;
                    string name = Path.GetFileName(entry.TrimEnd('\\', '/'));
                    foreach (string t in targets)
                    {
                        if (Similarity(name, t) * 100.0 >= s.SimilarityPercent)
                        {
                            found.Add(entry);
                            break;
                        }
                    }
                }
            }
            found.Sort((a, b) => a.Length.CompareTo(b.Length));
            // Drop children of already-matched directories so counts stay honest
            List<string> pruned = new List<string>();
            foreach (string p in found)
            {
                bool parentMatched = false;
                foreach (string q in pruned)
                {
                    if (p.StartsWith(q.TrimEnd('\\', '/') + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    { parentMatched = true; break; }
                }
                if (!parentMatched) pruned.Add(p);
            }
            return pruned;
        }

        private static System.Net.Http.HttpClient MakeClient()
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            System.Net.Http.HttpClient client = new System.Net.Http.HttpClient();
            client.Timeout = TimeSpan.FromSeconds(45);
            client.DefaultRequestHeaders.UserAgent.ParseAdd("LogForge/2.0 (logforge-v1)");
            return client;
        }

        public static string FetchManifest(string baseUrl)
        {
            try
            {
                using (System.Net.Http.HttpClient client = MakeClient())
                {
                    string json = client.GetStringAsync(ResolveManifestUrl(baseUrl)).Result;
                    Match v = Regex.Match(json, @"""version""\s*:\s*""([^""]+)""");
                    Match p = Regex.Match(json, @"""protocol""\s*:\s*""([^""]+)""");
                    if (p.Success && p.Groups[1].Value != "logforge-v1")
                        return "WARNING: protocol " + p.Groups[1].Value + " (expected logforge-v1)";
                    return "protocol=" + (p.Success ? p.Groups[1].Value : "unknown") +
                           ", version=" + (v.Success ? v.Groups[1].Value : "unknown");
                }
            }
            catch (Exception ex)
            {
                return "manifest unavailable (" + ex.Message + ")";
            }
        }

        private static byte[] DownloadZip(string zipUrl, string tempZipPath)
        {
            using (System.Net.Http.HttpClient client = MakeClient())
            {
                byte[] data = client.GetByteArrayAsync(zipUrl).Result;
                File.WriteAllBytes(tempZipPath, data);
                return data;
            }
        }

        private static List<string> ValidateArchive(string zipPath)
        {
            List<string> names = new List<string>();
            using (ZipArchive zip = ZipFile.OpenRead(zipPath))
            {
                if (zip.Entries.Count == 0) throw new InvalidDataException("Downloaded zip is empty.");
                foreach (ZipArchiveEntry e in zip.Entries)
                {
                    string n = e.FullName.Replace('\\', '/');
                    if (n.StartsWith("/") || n.Contains(":") || n.Split('/').Any(x => x == ".."))
                        throw new InvalidDataException("Unsafe path inside zip: " + e.FullName);
                    if (e.FullName.EndsWith("/")) continue;
                    names.Add(Path.GetFileName(n));
                }
            }
            if (names.Count == 0) throw new InvalidDataException("Downloaded zip contains no files.");
            return names;
        }

        private static int ClearFolderContents(string dir, string gameRoot, Action<string> log, bool dryRun)
        {
            if (!Directory.Exists(dir))
            {
                if (!dryRun) Directory.CreateDirectory(dir);
                log("  " + (dryRun ? "[dry] would create " : "created ") + dir);
                return 0;
            }
            int count = 0;
            foreach (string entry in Directory.EnumerateFileSystemEntries(dir, "*", SearchOption.TopDirectoryOnly))
            {
                if (!IsInside(gameRoot, entry))
                {
                    log("  SKIPPED (outside game folder): " + entry);
                    continue;
                }
                FileAttributes attr;
                try { attr = File.GetAttributes(entry); } catch { continue; }
                if ((attr & FileAttributes.ReparsePoint) != 0)
                {
                    log("  SKIPPED (symlink/junction): " + entry);
                    continue;
                }
                count++;
                log("  " + (dryRun ? "[dry] delete " : "delete ") + Path.GetFileName(entry));
                if (!dryRun)
                {
                    try
                    {
                        if ((attr & FileAttributes.Directory) != 0) Directory.Delete(entry, true);
                        else File.Delete(entry);
                    }
                    catch (Exception ex) { log("  FAILED: " + ex.Message); }
                }
            }
            return count;
        }

        private static int DeleteMatched(string path, string gameRoot, Action<string> log, bool dryRun)
        {
            if (!IsInside(gameRoot, path))
            {
                log("  SKIPPED (outside game folder): " + path);
                return 0;
            }
            FileAttributes attr;
            try { attr = File.GetAttributes(path); } catch { return 0; }
            if ((attr & FileAttributes.ReparsePoint) != 0)
            {
                log("  SKIPPED (symlink/junction): " + path);
                return 0;
            }
            log("  " + (dryRun ? "[dry] delete config " : "delete config ") + path.Substring(gameRoot.Length + 1));
            if (!dryRun)
            {
                try
                {
                    if ((attr & FileAttributes.Directory) != 0) Directory.Delete(path, true);
                    else File.Delete(path);
                }
                catch (Exception ex) { log("  FAILED: " + ex.Message); return 0; }
            }
            return 1;
        }

        public static CleanupReport Run(Settings s, bool dryRun, Action<string> log)
        {
            string root = NormalizeGameRoot(s.GameFolder);
            string zipUrl = ResolveZipUrl(s.LogsUrl, s.BannedLogTerms);
            CleanupReport report = new CleanupReport();
            report.ZipUrl = zipUrl;
            report.ManifestInfo = FetchManifest(s.LogsUrl);

            string tempDir = Path.Combine(Path.GetTempPath(), "LogForge_" + Guid.NewGuid().ToString("N").Substring(0, 8));
            string tempZip = Path.Combine(tempDir, "logs.zip");
            Directory.CreateDirectory(tempDir);
            try
            {
                log("Game folder : " + root);
                log("Logs URL    : " + zipUrl);
                log("Manifest    : " + report.ManifestInfo);
                log("");

                // Download and validate before touching any files
                log("Downloading logs.zip ...");
                DownloadZip(zipUrl, tempZip);
                List<string> archiveNames = ValidateArchive(tempZip);
                log("Validated archive: " + archiveNames.Count + " file(s) -> " + string.Join(", ", archiveNames.ToArray()));
                log("");

                if (dryRun) log("[DRY RUN] No files will be modified.");

                if (s.ClearLogs)
                {
                    log("Clearing logs folder (" + Path.Combine(root, "logs") + "):");
                    report.LogsDeleted = ClearFolderContents(Path.Combine(root, "logs"), root, log, dryRun);
                    log("");
                }
                if (s.ClearCrashReports)
                {
                    log("Clearing crash-reports folder:");
                    report.CrashDeleted = ClearFolderContents(Path.Combine(root, "crash-reports"), root, log, dryRun);
                    log("");
                }
                if (s.ClearConfigs)
                {
                    report.ConfigMatches = FindConfigMatches(root, s);
                    log("Config cleanup (>=" + s.SimilarityPercent + "% similar to: " + s.ConfigTargets + "):");
                    foreach (string p in report.ConfigMatches)
                        report.ConfigsDeleted += DeleteMatched(p, root, log, dryRun);
                    if (report.ConfigMatches.Count == 0) log("  no matches");
                    log("");
                }

                log("Extracting logs.zip into logs folder:");
                string logsDir = Path.Combine(root, "logs");
                if (!dryRun)
                {
                    if (!Directory.Exists(logsDir)) Directory.CreateDirectory(logsDir);
                    using (ZipArchive zip = ZipFile.OpenRead(tempZip))
                    {
                        foreach (ZipArchiveEntry e in zip.Entries)
                        {
                            if (e.FullName.EndsWith("/")) continue;
                            string dest = Path.Combine(logsDir, Path.GetFileName(e.FullName.Replace('\\', '/')));
                            if (!IsInside(root, dest)) throw new InvalidOperationException("Extraction escaped game folder.");
                            e.ExtractToFile(dest, true);
                            report.Extracted.Add(Path.GetFileName(dest));
                            log("  installed " + Path.GetFileName(dest));
                        }
                    }
                }
                else
                {
                    foreach (string n in archiveNames) log("  [dry] would install " + n);
                }
                report.ZipFilesInstalled = archiveNames.Count;

                if (s.DeleteZip && Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                    log("Temporary logs.zip removed (clean exit).");
                }
                else if (Directory.Exists(tempDir))
                {
                    log("Temporary zip kept at: " + tempZip + " (DeleteZip is off)");
                }

                log("");
                log("DONE" + (dryRun ? " (dry run)" : "") + ": logs=" + report.LogsDeleted +
                    ", crash-reports=" + report.CrashDeleted +
                    ", configs=" + report.ConfigsDeleted +
                    ", installed=" + report.ZipFilesInstalled);
                return report;
            }
            finally
            {
                if (s.DeleteZip && Directory.Exists(tempDir))
                {
                    try { Directory.Delete(tempDir, true); } catch { }
                }
            }
        }
    }
}
