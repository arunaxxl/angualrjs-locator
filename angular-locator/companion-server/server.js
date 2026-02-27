const express = require('express');
const cors = require('cors');
const { exec } = require('child_process');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const util = require('util');

const execAsync = util.promisify(exec);

const app = express();
const PORT = 9977;
const CONFIG_PATH = path.join(os.homedir(), '.angular-locator-config.json');

app.use(cors());
app.use(express.json());

/**
 * Reads the full config. Returns defaults if missing/invalid.
 * @returns {Promise<Object>}
 */
async function getConfig() {
    try {
        const data = await fs.readFile(CONFIG_PATH, 'utf8');
        const config = JSON.parse(data);
        return {
            ide: config.ide || 'vscode',
            projectRoot: config.projectRoot || process.cwd()
        };
    } catch (err) {
        return { ide: 'vscode', projectRoot: process.cwd() };
    }
}

/**
 * Saves config to disk.
 * @param {Object} config
 */
async function saveConfig(config) {
    try {
        const existing = await getConfig();
        const merged = { ...existing, ...config };
        await fs.writeFile(CONFIG_PATH, JSON.stringify(merged, null, 2), 'utf8');
    } catch (err) {
        console.error('Failed to save config:', err);
        throw err;
    }
}

/**
 * Recursively find all .js files in a directory (skips node_modules, .git, dist, build)
 * @param {string} dir
 * @param {string[]} results
 * @returns {string[]}
 */
function findJsFiles(dir, results = []) {
    const SKIP_DIRS = ['node_modules', '.git', 'dist', 'build', 'bower_components', '.tmp', 'coverage'];
    try {
        const entries = fsSync.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
            if (entry.isDirectory()) {
                if (!SKIP_DIRS.includes(entry.name) && !entry.name.startsWith('.')) {
                    findJsFiles(path.join(dir, entry.name), results);
                }
            } else if (entry.isFile() && /\.(js|ts|coffee)$/i.test(entry.name)) {
                results.push(path.join(dir, entry.name));
            }
        }
    } catch (e) {
        // Permission denied or similar — skip
    }
    return results;
}

/**
 * Recursively search for a file by its basename (any extension).
 * @param {string} dir
 * @param {string} targetName
 * @returns {string|null}
 */
function findFileByName(dir, targetName) {
    const SKIP_DIRS = ['node_modules', '.git', 'dist', 'build', 'bower_components', '.tmp', 'coverage'];
    try {
        const entries = fsSync.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
            if (entry.isDirectory()) {
                if (!SKIP_DIRS.includes(entry.name) && !entry.name.startsWith('.')) {
                    const found = findFileByName(path.join(dir, entry.name), targetName);
                    if (found) return found;
                }
            } else if (entry.isFile() && entry.name === targetName) {
                return path.join(dir, entry.name);
            }
        }
    } catch (e) {
        // skip
    }
    return null;
}

/**
 * Search for a controller or directive name across JS files.
 * Returns { file, line } of the best match.
 * @param {string} searchName - The controller/directive name to find
 * @param {string} projectRoot - Directory to search in
 * @returns {Promise<{file: string, line: number}|null>}
 */
async function findByName(searchName, projectRoot) {
    if (!searchName || searchName === 'Anonymous' || searchName === 'None' || searchName === 'Object') {
        return null;
    }

    // Clean up name — remove ng- prefixes, quotes, etc.
    const cleanName = searchName
        .replace(/^ng-/, '')
        .replace(/^ui-/, '')
        .replace(/['"]/g, '')
        .trim();

    if (!cleanName || cleanName.length < 2) return null;

    const jsFiles = findJsFiles(projectRoot);
    console.log(`[${new Date().toISOString()}] Searching ${jsFiles.length} JS files for "${cleanName}" in ${projectRoot}`);

    // Patterns to match: .controller('Name', .directive('name', function Name(
    const patterns = [
        new RegExp(`\\.controller\\s*\\(\\s*['"\`]${escapeRegex(cleanName)}['"\`]`, 'i'),
        new RegExp(`\\.directive\\s*\\(\\s*['"\`]${escapeRegex(cleanName)}['"\`]`, 'i'),
        new RegExp(`\\.component\\s*\\(\\s*['"\`]${escapeRegex(cleanName)}['"\`]`, 'i'),
        new RegExp(`\\.factory\\s*\\(\\s*['"\`]${escapeRegex(cleanName)}['"\`]`, 'i'),
        new RegExp(`\\.service\\s*\\(\\s*['"\`]${escapeRegex(cleanName)}['"\`]`, 'i'),
        new RegExp(`function\\s+${escapeRegex(cleanName)}\\s*\\(`, 'i'),
        new RegExp(`(var|let|const)\\s+${escapeRegex(cleanName)}\\s*=`, 'i'),
        new RegExp(`${escapeRegex(cleanName)}`, 'i') // Fallback: any mention
    ];

    // Try each pattern in priority order — first match wins
    for (let pi = 0; pi < patterns.length; pi++) {
        const pattern = patterns[pi];
        for (const filePath of jsFiles) {
            try {
                const content = await fs.readFile(filePath, 'utf8');
                const lines = content.split('\n');
                for (let i = 0; i < lines.length; i++) {
                    if (pattern.test(lines[i])) {
                        // For fallback pattern (last), only use it if no better match was found
                        if (pi === patterns.length - 1) {
                            // Only return fallback if the name appears as a standalone word
                            const wordPattern = new RegExp(`\\b${escapeRegex(cleanName)}\\b`);
                            if (!wordPattern.test(lines[i])) continue;
                        }
                        console.log(`[${new Date().toISOString()}] Found "${cleanName}" at ${filePath}:${i + 1} (pattern #${pi})`);
                        return { file: filePath, line: i + 1 };
                    }
                }
            } catch (e) {
                // Skip unreadable files
            }
        }
    }

    return null;
}

/**
 * Escape special regex characters in a string
 */
function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build and execute the IDE open command
 */
async function openInIde(targetPath, line) {
    const config = await getConfig();
    const ide = config.ide;
    const resolvedLine = line || 1;

    let command = '';
    if (ide === 'vscode') {
        command = `code --goto "${targetPath}:${resolvedLine}"`;
    } else if (ide === 'webstorm') {
        command = `idea --line ${resolvedLine} "${targetPath}"`;
    } else if (ide === 'atom') {
        command = `atom "${targetPath}:${resolvedLine}"`;
    } else {
        command = `code --goto "${targetPath}:${resolvedLine}"`;
    }

    console.log(`[${new Date().toISOString()}] Opening: ${targetPath}:${resolvedLine} via ${ide}`);
    await execAsync(command);
}

// ==================== ROUTES ====================

/**
 * GET /ping
 */
app.get('/ping', async (req, res) => {
    const config = await getConfig();
    res.json({ status: "ok", version: "1.0.0", projectRoot: config.projectRoot });
});

/**
 * POST /config
 */
app.post('/config', async (req, res) => {
    try {
        const { ide, projectRoot } = req.body;
        const update = {};
        if (ide) update.ide = ide;
        if (projectRoot) update.projectRoot = projectRoot;

        if (Object.keys(update).length === 0) {
            return res.status(400).json({ error: 'No fields provided' });
        }
        await saveConfig(update);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Failed to save config' });
    }
});

/**
 * POST /open
 * Opens a file directly by path. Tries multiple resolution strategies.
 */
app.post('/open', async (req, res) => {
    try {
        const { file, line } = req.body;

        if (!file) {
            console.error(`[${new Date().toISOString()}] Open request failed: Missing file path`);
            return res.status(400).json({ success: false, error: 'Missing file parameter' });
        }

        const config = await getConfig();
        const resolvedLine = line || 1;

        // Try multiple resolution strategies
        const candidatePaths = [
            path.resolve(config.projectRoot, file),
            path.resolve(config.projectRoot, '..', file),       // one level up
            path.resolve(config.projectRoot, '../..', file),     // two levels up
            path.resolve(process.cwd(), file),
        ];

        // Also try stripping leading directory segments to match subdirs
        // e.g. "pages/dashboard/dashboard.html" might be at "PortalMvc/pages/..."
        const segments = file.replace(/\\/g, '/').split('/');
        if (segments.length > 1) {
            candidatePaths.push(path.resolve(config.projectRoot, segments.slice(1).join('/')));
        }

        let targetPath = null;
        for (const candidate of candidatePaths) {
            try {
                await fs.access(candidate);
                targetPath = candidate;
                break;
            } catch (e) {
                // Try next candidate
            }
        }

        // If still not found, do a recursive search for the filename
        if (!targetPath) {
            const basename = path.basename(file);
            const allFiles = findJsFiles(config.projectRoot, []);
            // Also search for html files
            const searchDir = config.projectRoot;
            const found = findFileByName(searchDir, basename);
            if (found) {
                targetPath = found;
            }
        }

        if (!targetPath) {
            console.error(`[${new Date().toISOString()}] File not found after all strategies: ${file}`);
            return res.status(404).json({ success: false, error: `File not found: ${file}` });
        }

        await openInIde(targetPath, resolvedLine);
        res.json({ success: true, file: targetPath });

    } catch (err) {
        console.error(`[${new Date().toISOString()}] Error:`, err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * POST /find-and-open
 * Searches for a controller/directive by name, then opens it in the IDE.
 * Body: { name: string, type: "controller"|"directive"|"any" }
 */
app.post('/find-and-open', async (req, res) => {
    try {
        const { name, type } = req.body;

        if (!name) {
            return res.status(400).json({ success: false, error: 'Missing name parameter' });
        }

        const config = await getConfig();
        const result = await findByName(name, config.projectRoot);

        if (!result) {
            console.log(`[${new Date().toISOString()}] No file found for "${name}"`);
            return res.json({ success: false, error: `Could not find source file for "${name}"`, notFound: true });
        }

        await openInIde(result.file, result.line);
        res.json({ success: true, file: result.file, line: result.line });

    } catch (err) {
        console.error(`[${new Date().toISOString()}] find-and-open error:`, err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.listen(PORT, '0.0.0.0', async () => {
    const config = await getConfig();
    console.log(`AngularLocator companion server running on http://localhost:${PORT}`);
    console.log(`Project root: ${config.projectRoot}`);
    console.log('Use Alt+Click in your AngularJS application to open files.');
});
