const through = require('through2');
const path = require('path');
const { parse } = require('node-html-parser');

const PLUGIN_NAME = 'gulp-angular-locator';

/**
 * Gulp plugin for AngularLocator
 * Injects data-ngloc attributes into HTML views
 */
module.exports = function (options = {}) {
    return through.obj(function (file, enc, cb) {
        if (file.isNull()) {
            return cb(null, file);
        }

        if (file.isStream()) {
            this.emit('error', new Error(`${PLUGIN_NAME}: Streams not supported!`));
            return cb();
        }

        if (file.isBuffer()) {
            // Processing only html files
            if (path.extname(file.path) !== '.html') {
                return cb(null, file);
            }

            const relativePath = path.relative(file.cwd || process.cwd(), file.path).replace(/\\/g, '/');
            // Safely handle encoding using standard vinyl approach
            const source = file.contents.toString(enc || 'utf8');

            try {
                const root = parse(source);
                let searchStartIndex = 0;

                const walk = (node) => {
                    if (node.nodeType === 1) {
                        const tagName = node.tagName || node.rawTagName;
                        let lineNumber = 1;
                        const openTagStr = `<${tagName}`;
                        const foundIndex = source.indexOf(openTagStr, searchStartIndex);

                        if (foundIndex !== -1) {
                            const substr = source.substring(0, foundIndex);
                            lineNumber = substr.split('\n').length;
                            searchStartIndex = foundIndex + 1;
                        }

                        if (tagName && !['SCRIPT', 'STYLE'].includes(tagName.toUpperCase())) {
                            node.setAttribute('data-ngloc', `${relativePath}:${lineNumber}`);
                        }
                    }

                    if (node.childNodes && node.childNodes.length > 0) {
                        node.childNodes.forEach(child => walk(child));
                    }
                };

                walk(root);

                // Pack back to buffer with same encoding
                file.contents = Buffer.from(root.toString(), enc || 'utf8');

            } catch (err) {
                this.emit('error', new Error(`${PLUGIN_NAME}: Parsing HTML failed - ${err.message}`));
                return cb();
            }
        }

        cb(null, file);
    });
};
