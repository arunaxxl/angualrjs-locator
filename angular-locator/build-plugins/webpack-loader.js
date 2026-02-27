const path = require('path');

// Resolve node-html-parser from companion-server's node_modules
// so the consuming project doesn't need to install it separately
const COMPANION_NODE_MODULES = path.resolve(__dirname, '..', 'companion-server', 'node_modules');
const { parse } = require(path.join(COMPANION_NODE_MODULES, 'node-html-parser'));

/**
 * Webpack loader for AngularLocator
 * Injects data-ngloc attributes into HTML elements
 * to map them to source files and line numbers.
 * 
 * @param {string} source - Original HTML template string
 * @returns {string} Modified HTML with data-ngloc injected
 */
module.exports = function (source) {
    const rootContext = this.rootContext || process.cwd();
    const relativePath = path.relative(rootContext, this.resourcePath).replace(/\\/g, '/');

    // Parse HTML string into AST
    const root = parse(source);

    let searchStartIndex = 0;

    const walk = (node) => {
        if (node.nodeType === 1) { // ELEMENT_NODE
            const tagName = node.tagName || node.rawTagName;

            // Calculate a line number based on searching the source
            // We search from the last found position to roughly keep order
            let lineNumber = 1;
            const openTagStr = `<${tagName}`;
            const foundIndex = source.toLowerCase().indexOf(openTagStr.toLowerCase(), searchStartIndex);

            if (foundIndex !== -1) {
                // Count newlines up to foundIndex to get line number
                const substr = source.substring(0, foundIndex);
                lineNumber = substr.split('\n').length;
                searchStartIndex = foundIndex + 1; // move forward for next node
            }

            // Do not modify script or style tags or comment nodes
            if (tagName && !['SCRIPT', 'STYLE'].includes(tagName.toUpperCase())) {
                node.setAttribute('data-ngloc', `${relativePath}:${lineNumber}`);
            }
        }

        // Traverse children
        if (node.childNodes && node.childNodes.length > 0) {
            node.childNodes.forEach(child => walk(child));
        }
    };

    walk(root);

    return root.toString();
};
