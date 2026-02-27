document.addEventListener('DOMContentLoaded', async () => {
    const statusIndicator = document.getElementById('statusIndicator');
    const ideSelect = document.getElementById('ideSelect');
    const projectRootInput = document.getElementById('projectRoot');
    const saveBtn = document.getElementById('saveBtn');
    const feedback = document.getElementById('feedback');

    // Check server status and load current config
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2000);

        const response = await fetch('http://localhost:9977/ping', { signal: controller.signal });
        clearTimeout(timeoutId);

        if (response.ok) {
            const data = await response.json();
            statusIndicator.textContent = 'Companion server: Connected ✓';
            statusIndicator.className = 'status connected';

            // Fill in current project root from server
            if (data.projectRoot) {
                projectRootInput.value = data.projectRoot;
            }
        } else {
            throw new Error('Not OK');
        }
    } catch (err) {
        statusIndicator.textContent = 'Companion server: Not running ✗';
        statusIndicator.className = 'status disconnected';
    }

    // Load saved IDE preference from local storage
    chrome.storage.local.get(['ide', 'projectRoot'], function (result) {
        if (result.ide) {
            ideSelect.value = result.ide;
        }
        // Only use stored projectRoot if server didn't provide one
        if (result.projectRoot && !projectRootInput.value) {
            projectRootInput.value = result.projectRoot;
        }
    });

    // Save button
    saveBtn.addEventListener('click', async () => {
        const selectedIde = ideSelect.value;
        const projectRoot = projectRootInput.value.trim();

        // Save locally
        chrome.storage.local.set({ ide: selectedIde, projectRoot: projectRoot });

        try {
            const payload = { ide: selectedIde };
            if (projectRoot) {
                payload.projectRoot = projectRoot;
            }

            const res = await fetch('http://localhost:9977/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                feedback.textContent = '✓ Settings saved!';
                feedback.style.color = '#2e7d32';
            } else {
                throw new Error('Save failed');
            }
        } catch (err) {
            feedback.textContent = '⚠ Saved locally (server not running)';
            feedback.style.color = '#c62828';
        }

        feedback.style.display = 'block';
        setTimeout(() => { feedback.style.display = 'none'; }, 3000);
    });
});
