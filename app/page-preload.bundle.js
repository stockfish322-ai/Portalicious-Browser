"use strict";
var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// node_modules/@ghostery/adblocker-content/dist/commonjs/index.js
var require_commonjs = __commonJS({
  "node_modules/@ghostery/adblocker-content/dist/commonjs/index.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.DOMMonitor = void 0;
    exports2.extractFeaturesFromDOM = extractFeaturesFromDOM2;
    exports2.autoRemoveScript = autoRemoveScript;
    exports2.injectScript = injectScript;
    var SCRIPT_ID = "ghostery-adblocker-script";
    var IGNORED_TAGS = /* @__PURE__ */ new Set(["br", "head", "link", "meta", "script", "style", "s"]);
    function debounce(fn, { waitFor, maxWait }) {
      let delayedTimer;
      let maxWaitTimer;
      const clear = () => {
        clearTimeout(delayedTimer);
        clearTimeout(maxWaitTimer);
        delayedTimer = void 0;
        maxWaitTimer = void 0;
      };
      const run = () => {
        clear();
        fn();
      };
      return [
        () => {
          if (maxWait > 0 && maxWaitTimer === void 0) {
            maxWaitTimer = setTimeout(run, maxWait);
          }
          clearTimeout(delayedTimer);
          delayedTimer = setTimeout(run, waitFor);
        },
        clear
      ];
    }
    function isElement(node) {
      return node.nodeType === 1;
    }
    function getElementsFromMutations(mutations) {
      const elements = [];
      for (const mutation of mutations) {
        if (mutation.type === "attributes") {
          if (isElement(mutation.target)) {
            elements.push(mutation.target);
          }
        } else if (mutation.type === "childList") {
          for (const addedNode of mutation.addedNodes) {
            if (isElement(addedNode) && addedNode.id !== SCRIPT_ID) {
              elements.push(addedNode);
            }
          }
        }
      }
      return elements;
    }
    function extractFeaturesFromDOM2(roots = [document.documentElement]) {
      const ignoredTags = /* @__PURE__ */ new Set(["br", "head", "link", "meta", "script", "style", "s"]);
      const classes = /* @__PURE__ */ new Set();
      const hrefs = /* @__PURE__ */ new Set();
      const ids = /* @__PURE__ */ new Set();
      const seenElements = /* @__PURE__ */ new Set();
      for (const root of roots) {
        for (const element of [
          root,
          ...root.querySelectorAll("[id]:not(html):not(body),[class]:not(html):not(body),[href]:not(html):not(body)")
        ]) {
          if (seenElements.has(element)) {
            continue;
          }
          seenElements.add(element);
          if (ignoredTags.has(element.nodeName.toLowerCase())) {
            continue;
          }
          const id = element.getAttribute("id");
          if (typeof id === "string") {
            ids.add(id);
          }
          const classList = element.classList;
          for (const classEntry of classList) {
            classes.add(classEntry);
          }
          const href = element.getAttribute("href");
          if (typeof href === "string") {
            hrefs.add(href);
          }
        }
      }
      return {
        classes: Array.from(classes),
        hrefs: Array.from(hrefs),
        ids: Array.from(ids)
      };
    }
    var DOMMonitor2 = class {
      constructor(cb) {
        this.cb = cb;
        this.knownIds = /* @__PURE__ */ new Set();
        this.knownHrefs = /* @__PURE__ */ new Set();
        this.knownClasses = /* @__PURE__ */ new Set();
        this.observer = null;
      }
      queryAll(window2) {
        this.cb({ type: "elements", elements: [window2.document.documentElement] });
        this.handleUpdatedNodes([window2.document.documentElement]);
      }
      start(window2) {
        if (this.observer === null && window2.MutationObserver !== void 0) {
          const nodes = /* @__PURE__ */ new Set();
          const handleUpdatedNodesCallback = () => {
            this.handleUpdatedNodes(Array.from(nodes));
            nodes.clear();
          };
          const [debouncedHandleUpdatedNodes, cancelHandleUpdatedNodes] = debounce(handleUpdatedNodesCallback, {
            waitFor: 25,
            maxWait: 1e3
          });
          this.observer = new window2.MutationObserver((mutations) => {
            getElementsFromMutations(mutations).forEach(nodes.add, nodes);
            if (nodes.size > 512) {
              cancelHandleUpdatedNodes();
              handleUpdatedNodesCallback();
            } else {
              debouncedHandleUpdatedNodes();
            }
          });
          this.observer.observe(window2.document.documentElement, {
            // Monitor some attributes
            attributes: true,
            attributeFilter: ["class", "id", "href"],
            childList: true,
            subtree: true
          });
        }
      }
      stop() {
        if (this.observer !== null) {
          this.observer.disconnect();
          this.observer = null;
        }
      }
      handleNewFeatures({ hrefs, ids, classes }) {
        const newIds = [];
        const newClasses = [];
        const newHrefs = [];
        for (const id of ids) {
          if (this.knownIds.has(id) === false) {
            newIds.push(id);
            this.knownIds.add(id);
          }
        }
        for (const cls of classes) {
          if (this.knownClasses.has(cls) === false) {
            newClasses.push(cls);
            this.knownClasses.add(cls);
          }
        }
        for (const href of hrefs) {
          if (this.knownHrefs.has(href) === false) {
            newHrefs.push(href);
            this.knownHrefs.add(href);
          }
        }
        if (newIds.length !== 0 || newClasses.length !== 0 || newHrefs.length !== 0) {
          this.cb({
            type: "features",
            classes: newClasses,
            hrefs: newHrefs,
            ids: newIds
          });
          return true;
        }
        return false;
      }
      handleUpdatedNodes(elements) {
        if (elements.length !== 0) {
          this.cb({
            type: "elements",
            elements: elements.filter((e) => IGNORED_TAGS.has(e.nodeName.toLowerCase()) === false)
          });
          return this.handleNewFeatures(extractFeaturesFromDOM2(elements));
        }
        return false;
      }
    };
    exports2.DOMMonitor = DOMMonitor2;
    function autoRemoveScript(script) {
      return `try{${script}}catch(c){}!function(){var c=document.currentScript,e=c&&c.parentNode;e&&e.removeChild(c)}();`;
    }
    function insertNode(node, document2) {
      const parent = document2.head || document2.documentElement || document2;
      if (parent !== null) {
        parent.appendChild(node);
      }
    }
    function injectScriptlet(s, doc) {
      const script = doc.createElement("script");
      script.type = "text/javascript";
      script.id = SCRIPT_ID;
      script.async = false;
      script.appendChild(doc.createTextNode(autoRemoveScript(s)));
      insertNode(script, doc);
    }
    function isFirefox(doc) {
      var _a, _b, _c;
      try {
        return ((_c = (_b = (_a = doc.defaultView) == null ? void 0 : _a.navigator) == null ? void 0 : _b.userAgent) == null ? void 0 : _c.indexOf("Firefox")) !== -1;
      } catch (e) {
        return false;
      }
    }
    async function injectScriptletFirefox(s, doc) {
      const win = doc.defaultView;
      const script = doc.createElement("script");
      script.async = false;
      script.id = SCRIPT_ID;
      const blob = new win.Blob([autoRemoveScript(s)], { type: "text/javascript; charset=utf-8" });
      const url = win.URL.createObjectURL(blob);
      script.src = await url;
      insertNode(script, doc);
      win.URL.revokeObjectURL(url);
    }
    function injectScript(s, doc) {
      if (isFirefox(doc)) {
        injectScriptletFirefox(s, doc);
      } else {
        injectScriptlet(s, doc);
      }
    }
  }
});

// node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/types.js
var require_types = __commonJS({
  "node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/types.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.isAtoms = isAtoms;
    exports2.isAST = isAST;
    function isAtoms(tokens) {
      return tokens.every((token) => typeof token !== "string");
    }
    function isAST(tokens) {
      return tokens.every((token) => token.type !== "comma" && token.type !== "combinator");
    }
  }
});

// node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/parse.js
var require_parse = __commonJS({
  "node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/parse.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.RECURSIVE_PSEUDO_CLASSES = void 0;
    exports2.isEscaped = isEscaped;
    exports2.gobbleQuotes = gobbleQuotes;
    exports2.gobbleParens = gobbleParens;
    exports2.replace = replace;
    exports2.tokenize = tokenize;
    exports2.parse = parse;
    var types_js_1 = require_types();
    exports2.RECURSIVE_PSEUDO_CLASSES = /* @__PURE__ */ new Set([
      "any",
      "dir",
      "has",
      "host-context",
      "is",
      "matches",
      "not",
      "where"
    ]);
    var TOKENS = {
      attribute: /\[\s*(?:(?<namespace>\*|[-\w]*)\|)?(?<name>[-\w\u{0080}-\u{FFFF}]+)\s*(?:(?<operator>\W?=)\s*(?<value>.+?)\s*(?<caseSensitive>[iIsS])?\s*)?\]/gu,
      id: /#(?<name>(?:[-\w\u{0080}-\u{FFFF}]|\\.)+)/gu,
      class: /\.(?<name>(?:[-\w\u{0080}-\u{FFFF}]|\\.)+)/gu,
      comma: /\s*,\s*/g,
      // must be before combinator
      combinator: /\s*[\s>+~]\s*/g,
      // this must be after attribute
      "pseudo-element": /::(?<name>[-\w\u{0080}-\u{FFFF}]+)(?:\((?:¶*)\))?/gu,
      // this must be before pseudo-class
      "pseudo-class": /:(?<name>[-\w\u{0080}-\u{FFFF}]+)(?:\((?<argument>¶*)\))?/gu,
      type: /(?:(?<namespace>\*|[-\w]*)\|)?(?<name>[-\w\u{0080}-\u{FFFF}]+)|\*/gu
      // this must be last
    };
    var TOKENS_WITH_PARENS = /* @__PURE__ */ new Set(["pseudo-class", "pseudo-element"]);
    var TOKENS_WITH_STRINGS = /* @__PURE__ */ new Set([...TOKENS_WITH_PARENS, "attribute"]);
    var TRIM_TOKENS = /* @__PURE__ */ new Set(["combinator", "comma"]);
    var TOKENS_FOR_RESTORE = Object.assign({}, TOKENS);
    TOKENS_FOR_RESTORE["pseudo-element"] = RegExp(TOKENS["pseudo-element"].source.replace("(?<argument>\xB6*)", "(?<argument>.*?)"), "gu");
    TOKENS_FOR_RESTORE["pseudo-class"] = RegExp(TOKENS["pseudo-class"].source.replace("(?<argument>\xB6*)", "(?<argument>.*)"), "gu");
    function splitOnMatch(pattern, str) {
      pattern.lastIndex = 0;
      const match = pattern.exec(str);
      if (match === null) {
        return void 0;
      }
      const from = match.index - 1;
      const content = match[0];
      const before = str.slice(0, from + 1);
      const after = str.slice(from + content.length + 1);
      return [before, [content, match.groups || {}], after];
    }
    var GRAMMAR = [
      // attribute
      (str) => {
        const match = splitOnMatch(TOKENS.attribute, str);
        if (match === void 0) {
          return void 0;
        }
        const [before, [content, { name, operator, value, namespace, caseSensitive }], after] = match;
        if (name === void 0) {
          return void 0;
        }
        return [
          before,
          {
            type: "attribute",
            content,
            length: content.length,
            namespace,
            caseSensitive,
            pos: [],
            name,
            operator,
            value
          },
          after
        ];
      },
      // #id
      (str) => {
        const match = splitOnMatch(TOKENS.id, str);
        if (match === void 0) {
          return void 0;
        }
        const [before, [content, { name }], after] = match;
        if (name === void 0) {
          return void 0;
        }
        return [
          before,
          {
            type: "id",
            content,
            length: content.length,
            pos: [],
            name
          },
          after
        ];
      },
      // .class
      (str) => {
        const match = splitOnMatch(TOKENS.class, str);
        if (match === void 0) {
          return void 0;
        }
        const [before, [content, { name }], after] = match;
        if (name === void 0) {
          return void 0;
        }
        return [
          before,
          {
            type: "class",
            content,
            length: content.length,
            pos: [],
            name
          },
          after
        ];
      },
      // comma ,
      (str) => {
        const match = splitOnMatch(TOKENS.comma, str);
        if (match === void 0) {
          return void 0;
        }
        const [before, [content], after] = match;
        return [
          before,
          {
            type: "comma",
            content,
            length: content.length,
            pos: []
          },
          after
        ];
      },
      // combinator
      (str) => {
        const match = splitOnMatch(TOKENS.combinator, str);
        if (match === void 0) {
          return void 0;
        }
        const [before, [content], after] = match;
        return [
          before,
          {
            type: "combinator",
            content,
            length: content.length,
            pos: []
          },
          after
        ];
      },
      // pseudo-element
      (str) => {
        const match = splitOnMatch(TOKENS["pseudo-element"], str);
        if (match === void 0) {
          return void 0;
        }
        const [before, [content, { name }], after] = match;
        if (name === void 0) {
          return void 0;
        }
        return [
          before,
          {
            type: "pseudo-element",
            content,
            length: content.length,
            pos: [],
            name
          },
          after
        ];
      },
      // pseudo-class
      (str) => {
        const match = splitOnMatch(TOKENS["pseudo-class"], str);
        if (match === void 0) {
          return void 0;
        }
        const [before, [content, { name, argument }], after] = match;
        if (name === void 0) {
          return void 0;
        }
        return [
          before,
          {
            type: "pseudo-class",
            content,
            length: content.length,
            pos: [],
            name,
            argument,
            subtree: void 0
          },
          after
        ];
      },
      // type
      (str) => {
        const match = splitOnMatch(TOKENS.type, str);
        if (match === void 0) {
          return void 0;
        }
        const [before, [content, { name, namespace }], after] = match;
        return [
          before,
          {
            type: "type",
            content,
            length: content.length,
            namespace,
            pos: [],
            name
          },
          after
        ];
      }
    ];
    function tokenizeBy(text) {
      if (!text) {
        return [];
      }
      const strarr = [text];
      for (const tokenizer of GRAMMAR) {
        for (let i = 0; i < strarr.length; i++) {
          const str = strarr[i];
          if (typeof str === "string") {
            const match = tokenizer(str);
            if (match !== void 0) {
              strarr.splice(i, 1, ...match.filter((a) => a.length !== 0));
            }
          }
        }
      }
      let offset = 0;
      for (const token of strarr) {
        if (typeof token !== "string") {
          token.pos = [offset, offset + token.length];
          if (TRIM_TOKENS.has(token.type)) {
            token.content = token.content.trim() || " ";
          }
        }
        offset += token.length;
      }
      if ((0, types_js_1.isAtoms)(strarr)) {
        return strarr;
      }
      return [];
    }
    function restoreNested(tokens, strings, regex, types) {
      for (const str of strings) {
        for (const token of tokens) {
          if (types.has(token.type) && token.pos[0] < str.start && str.start < token.pos[1]) {
            const content = token.content;
            token.content = token.content.replace(regex, str.str);
            if (token.content !== content) {
              TOKENS_FOR_RESTORE[token.type].lastIndex = 0;
              const match = TOKENS_FOR_RESTORE[token.type].exec(token.content);
              if (match !== null) {
                Object.assign(token, match.groups);
              }
            }
          }
        }
      }
    }
    function isEscaped(str, index) {
      let backslashes = 0;
      index -= 1;
      while (index >= 0 && str[index] === "\\") {
        backslashes += 1;
        index -= 1;
      }
      return backslashes % 2 !== 0;
    }
    function gobbleQuotes(text, quote, start) {
      let end = start + 1;
      while ((end = text.indexOf(quote, end)) !== -1 && isEscaped(text, end) === true) {
        end += 1;
      }
      if (end === -1) {
        return void 0;
      }
      return text.slice(start, end + 1);
    }
    function gobbleParens(text, start) {
      let stack = 0;
      for (let i = start; i < text.length; i++) {
        const char = text[i];
        if (char === "(") {
          stack += 1;
        } else if (char === ")") {
          if (stack > 0) {
            stack -= 1;
          } else {
            return void 0;
          }
        }
        if (stack === 0) {
          return text.slice(start, i + 1);
        }
      }
      return void 0;
    }
    function replace(selector, replacement, opening, gobble) {
      const strings = [];
      let offset = 0;
      while ((offset = selector.indexOf(opening, offset)) !== -1) {
        const str = gobble(selector, offset);
        if (str === void 0) {
          break;
        }
        strings.push({ str, start: offset });
        selector = `${selector.slice(0, offset + 1)}${replacement.repeat(str.length - 2)}${selector.slice(offset + str.length - 1)}`;
        offset += str.length;
      }
      return [strings, selector];
    }
    function tokenize(selector) {
      if (typeof selector !== "string") {
        return [];
      }
      selector = selector.trim();
      if (selector.length === 0) {
        return [];
      }
      const [doubleQuotes, selectorWithoutDoubleQuotes] = replace(selector, "\xA7", '"', (text, start) => gobbleQuotes(text, '"', start));
      const [singleQuotes, selectorWithoutQuotes] = replace(selectorWithoutDoubleQuotes, "\xA7", "'", (text, start) => gobbleQuotes(text, "'", start));
      const [parens, selectorWithoutParens] = replace(selectorWithoutQuotes, "\xB6", "(", gobbleParens);
      const tokens = tokenizeBy(selectorWithoutParens);
      restoreNested(tokens, parens, /\(¶*\)/, TOKENS_WITH_PARENS);
      restoreNested(tokens, doubleQuotes, /"§*"/, TOKENS_WITH_STRINGS);
      restoreNested(tokens, singleQuotes, /'§*'/, TOKENS_WITH_STRINGS);
      return tokens;
    }
    function nestTokens(tokens, { list = true } = {}) {
      if (list === true && tokens.some((t) => t.type === "comma")) {
        const selectors = [];
        const temp = [];
        for (let i = 0; i < tokens.length; i += 1) {
          const token = tokens[i];
          if (token.type === "comma") {
            if (temp.length === 0) {
              throw new Error("Incorrect comma at " + i);
            }
            const sub = nestTokens(temp, { list: false });
            if (sub !== void 0) {
              selectors.push(sub);
            }
            temp.length = 0;
          } else {
            temp.push(token);
          }
        }
        if (temp.length === 0) {
          throw new Error("Trailing comma");
        } else {
          const sub = nestTokens(temp, { list: false });
          if (sub !== void 0) {
            selectors.push(sub);
          }
        }
        return { type: "list", list: selectors };
      }
      for (let i = tokens.length - 1; i >= 0; i--) {
        const token = tokens[i];
        if (token.type === "combinator") {
          const left = nestTokens(tokens.slice(0, i));
          const right = nestTokens(tokens.slice(i + 1));
          if (right === void 0) {
            return void 0;
          }
          if (token.content !== " " && token.content !== "~" && token.content !== "+" && token.content !== ">") {
            return void 0;
          }
          return {
            type: "complex",
            combinator: token.content,
            left,
            right
          };
        }
      }
      if (tokens.length === 0) {
        return void 0;
      }
      if ((0, types_js_1.isAST)(tokens)) {
        if (tokens.length === 1) {
          return tokens[0];
        }
        return {
          type: "compound",
          compound: [...tokens]
          // clone to avoid pointers messing up the AST
        };
      }
      return void 0;
    }
    function walk(node, callback, o, parent) {
      if (node === void 0) {
        return;
      }
      if (node.type === "complex") {
        walk(node.left, callback, o, node);
        walk(node.right, callback, o, node);
      } else if (node.type === "compound") {
        for (const n of node.compound) {
          walk(n, callback, o, node);
        }
      } else if (node.type === "pseudo-class" && node.subtree !== void 0 && o !== void 0 && o.type === "pseudo-class" && o.subtree !== void 0) {
        walk(node.subtree, callback, o, node);
      }
      callback(node, parent);
    }
    function parse(selector, { recursive = true, list = true } = {}) {
      const tokens = tokenize(selector);
      if (tokens.length === 0) {
        return void 0;
      }
      const ast = nestTokens(tokens, { list });
      if (recursive === true) {
        walk(ast, (node) => {
          if (node.type === "pseudo-class" && node.argument && node.name !== void 0 && exports2.RECURSIVE_PSEUDO_CLASSES.has(node.name)) {
            node.subtree = parse(node.argument, { recursive: true, list: true });
          }
        });
      }
      return ast;
    }
  }
});

// node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/extended.js
var require_extended = __commonJS({
  "node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/extended.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.SelectorType = exports2.PSEUDO_DIRECTIVES = exports2.PSEUDO_ELEMENTS = exports2.PSEUDO_CLASSES = exports2.EXTENDED_PSEUDO_CLASSES = void 0;
    exports2.classifySelector = classifySelector;
    exports2.destructAST = destructAST;
    exports2.indexOfPseudoDirective = indexOfPseudoDirective;
    var parse_js_1 = require_parse();
    exports2.EXTENDED_PSEUDO_CLASSES = /* @__PURE__ */ new Set([
      // '-abp-contains',
      // '-abp-has',
      // '-abp-properties',
      "has-text",
      "matches-path",
      "matches-attr",
      "matches-css",
      "matches-css-after",
      "matches-css-before",
      "upward",
      "xpath"
      // 'if',
      // 'if-not',
      // 'min-text-length',
      // 'nth-ancestor',
      // 'watch-attr',
      // 'watch-attrs',
    ]);
    exports2.PSEUDO_CLASSES = /* @__PURE__ */ new Set([
      "active",
      "any",
      "any-link",
      "blank",
      "checked",
      "default",
      "defined",
      "dir",
      "disabled",
      "empty",
      "enabled",
      "first",
      "first-child",
      "first-of-type",
      "focus",
      "focus-visible",
      "focus-within",
      "fullscreen",
      "has",
      "host",
      "host-context",
      "hover",
      "in-range",
      "indeterminate",
      "invalid",
      "is",
      "lang",
      "last-child",
      "last-of-type",
      "left",
      "link",
      "matches",
      // NOTE: by default we consider `:not(...)` to be a normal CSS selector since,
      // we are only interested in cases where the argument is an extended selector.
      // If that is the case, it will still be detected as such.
      "not",
      "nth-child",
      "nth-last-child",
      "nth-last-of-type",
      "nth-of-type",
      "only-child",
      "only-of-type",
      "optional",
      "out-of-range",
      "placeholder-shown",
      "read-only",
      "read-write",
      "required",
      "right",
      "root",
      "scope",
      "target",
      "valid",
      "visited",
      "where"
    ]);
    exports2.PSEUDO_ELEMENTS = /* @__PURE__ */ new Set(["after", "before", "first-letter", "first-line"]);
    exports2.PSEUDO_DIRECTIVES = /* @__PURE__ */ new Set(["remove", "remove-attr", "remove-class"]);
    var SelectorType;
    (function(SelectorType2) {
      SelectorType2[SelectorType2["Normal"] = 0] = "Normal";
      SelectorType2[SelectorType2["Extended"] = 1] = "Extended";
      SelectorType2[SelectorType2["Invalid"] = 2] = "Invalid";
    })(SelectorType || (exports2.SelectorType = SelectorType = {}));
    function classifySelector(selector) {
      if (selector.indexOf(":") === -1) {
        return SelectorType.Normal;
      }
      const tokens = (0, parse_js_1.tokenize)(selector);
      let foundSupportedExtendedSelector = false;
      for (const token of tokens) {
        if (token.type === "pseudo-class") {
          const { name } = token;
          if (exports2.EXTENDED_PSEUDO_CLASSES.has(name) === true || exports2.PSEUDO_DIRECTIVES.has(name) === true) {
            foundSupportedExtendedSelector = true;
          } else if (exports2.PSEUDO_CLASSES.has(name) === false && exports2.PSEUDO_ELEMENTS.has(name) === false) {
            return SelectorType.Invalid;
          }
          if (name === "has" && token.argument !== void 0 && token.argument.indexOf(":has(") !== -1) {
            foundSupportedExtendedSelector = true;
          }
          if (foundSupportedExtendedSelector === false && token.argument !== void 0 && parse_js_1.RECURSIVE_PSEUDO_CLASSES.has(name) === true) {
            const argumentType = classifySelector(token.argument);
            if (argumentType === SelectorType.Invalid) {
              return argumentType;
            } else if (argumentType === SelectorType.Extended) {
              foundSupportedExtendedSelector = true;
            }
          }
        }
      }
      if (foundSupportedExtendedSelector === true) {
        return SelectorType.Extended;
      }
      return SelectorType.Normal;
    }
    function destructAST(ast) {
      if (ast.type === "compound") {
        const last = ast.compound[ast.compound.length - 1];
        if (last.type === "pseudo-class" && exports2.PSEUDO_DIRECTIVES.has(last.name)) {
          if (ast.compound.length < 3) {
            return {
              element: ast.compound[0],
              directive: last
            };
          }
          return {
            element: {
              type: "compound",
              compound: ast.compound.slice(0, -1)
            },
            directive: last
          };
        }
      }
      return {
        element: ast,
        directive: null
      };
    }
    function indexOfPseudoDirective(selector) {
      let i = selector.lastIndexOf(")");
      if (i === -1) {
        return -1;
      }
      while (i--) {
        const c = selector.charCodeAt(i);
        if (c < 33)
          continue;
        if (c === 39 || c === 34 || c === 96) {
          while (i--) {
            if (selector.charCodeAt(i) === c) {
              break;
            }
          }
          break;
        }
      }
      if (i < 0)
        i = selector.length;
      while (i--) {
        if (selector.charCodeAt(i) === 40) {
          break;
        }
      }
      const lastIndexOfColon = selector.lastIndexOf(":", i);
      if (exports2.PSEUDO_DIRECTIVES.has(selector.slice(lastIndexOfColon + 1, i))) {
        return lastIndexOfColon;
      }
      return -1;
    }
  }
});

// node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/eval.js
var require_eval = __commonJS({
  "node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/eval.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.matchPattern = matchPattern;
    exports2.matches = matches;
    exports2.isExtendedSelector = isExtendedSelector;
    exports2.querySelectorAll = querySelectorAll2;
    exports2.handlePseudoDirective = handlePseudoDirective;
    var extended_js_1 = require_extended();
    var createXpathExpression = /* @__PURE__ */ (function() {
      const expressions = [];
      return function compile(query) {
        for (const [literal, expression2] of expressions) {
          if (query === literal) {
            return expression2;
          }
        }
        const expression = document.createExpression(query);
        expressions.push([query, expression]);
        return expression;
      };
    })();
    function handleXPathSelector(element, xpathExpression) {
      try {
        if (typeof Node === "undefined" || typeof XPathResult === "undefined") {
          return [];
        }
        const result = createXpathExpression(xpathExpression).evaluate(element, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE);
        if (result.resultType !== XPathResult.ORDERED_NODE_SNAPSHOT_TYPE) {
          return [];
        }
        const elements = [];
        for (let i = 0; i < result.snapshotLength; i++) {
          const node = result.snapshotItem(i);
          if ((node == null ? void 0 : node.nodeType) === Node.ELEMENT_NODE) {
            elements.push(node);
          }
        }
        return elements;
      } catch (e) {
        return [];
      }
    }
    function parseCSSValue(cssValue) {
      const firstColonIndex = cssValue.indexOf(":");
      if (firstColonIndex === -1) {
        throw new Error("Invalid CSS value format: no colon found");
      }
      const property = cssValue.slice(0, firstColonIndex).trim();
      const value = cssValue.slice(firstColonIndex + 1).trim();
      const isRegex = value.startsWith("/") && value.lastIndexOf("/") > 0;
      return { property, value, isRegex };
    }
    function matchCSSProperty(element, cssValue, pseudoElement) {
      const { property, value, isRegex } = parseCSSValue(cssValue);
      const win = element.ownerDocument && element.ownerDocument.defaultView;
      if (!win)
        throw new Error("No window context for element");
      const computedStyle = win.getComputedStyle(element, pseudoElement);
      const actualValue = computedStyle[property];
      if (isRegex) {
        const regex = parseRegex(value);
        return regex.test(actualValue);
      }
      return actualValue === value;
    }
    function parseRegex(str) {
      if (str.startsWith("/") && str.lastIndexOf("/") > 0) {
        const lastSlashIndex = str.lastIndexOf("/");
        const pattern = str.slice(1, lastSlashIndex);
        const flags = str.slice(lastSlashIndex + 1);
        if (flags.length > 3 || !/^[imu]*$/.test(flags)) {
          throw new Error(`Invalid regex flags: ${flags}`);
        }
        return new RegExp(pattern, flags);
      } else {
        return new RegExp(str);
      }
    }
    function stripsWrappingQuotes(str) {
      if (str.startsWith('"') && str.endsWith('"') || str.startsWith("'") && str.endsWith("'")) {
        return str.slice(1, -1);
      }
      return str;
    }
    function matchPattern(pattern, text) {
      pattern = stripsWrappingQuotes(pattern);
      if (pattern.startsWith("/") && (pattern.endsWith("/") || pattern.endsWith("/i"))) {
        let caseSensitive = true;
        pattern = pattern.slice(1);
        if (pattern.endsWith("/")) {
          pattern = pattern.slice(0, -1);
        } else {
          pattern = pattern.slice(0, -2);
          caseSensitive = false;
        }
        return new RegExp(pattern, caseSensitive === false ? "i" : void 0).test(text);
      }
      return text.includes(pattern);
    }
    function matches(element, selector) {
      var _a;
      if (selector.type === "id" || selector.type === "class" || selector.type === "type" || selector.type === "attribute") {
        return element.matches(selector.content);
      } else if (selector.type === "list") {
        return selector.list.some((s) => matches(element, s));
      } else if (selector.type === "compound") {
        return selector.compound.every((s) => matches(element, s));
      } else if (selector.type === "pseudo-class") {
        if (selector.name === "has") {
          return selector.subtree !== void 0 && querySelectorAll2(element, selector.subtree).length !== 0;
        } else if (selector.name === "not") {
          return selector.subtree !== void 0 && traverse(element, [selector.subtree]).length === 0;
        } else if (selector.name === "has-text") {
          const { argument } = selector;
          if (argument === void 0) {
            return false;
          }
          const text = element.textContent;
          if (text === null) {
            return false;
          }
          return matchPattern(argument, text.trim());
        } else if (selector.name === "min-text-length") {
          const minLength = Number(selector.argument);
          if (Number.isNaN(minLength) || minLength < 0) {
            return false;
          }
          const text = element.textContent;
          if (text === null) {
            return false;
          }
          return text.length >= minLength;
        } else if (selector.name === "matches-path") {
          const { argument } = selector;
          if (argument === void 0) {
            return false;
          }
          const window2 = (_a = element.ownerDocument) == null ? void 0 : _a.defaultView;
          if (!window2) {
            return false;
          }
          const path = window2.location.pathname;
          const search = window2.location.search;
          const fullUrl = path + search;
          try {
            const regex = parseRegex(argument);
            return regex.test(fullUrl);
          } catch (e) {
            return fullUrl.includes(argument);
          }
        } else if (selector.name === "matches-attr") {
          const { argument } = selector;
          if (argument === void 0) {
            return false;
          }
          const indexOfEqual = argument.indexOf("=");
          let namePattern;
          let valuePattern;
          if (indexOfEqual === -1) {
            namePattern = argument;
          } else {
            namePattern = argument.slice(0, indexOfEqual);
            valuePattern = argument.slice(indexOfEqual + 1);
          }
          namePattern = stripsWrappingQuotes(namePattern);
          valuePattern = valuePattern ? stripsWrappingQuotes(valuePattern) : void 0;
          let valueRegex = null;
          if ((valuePattern == null ? void 0 : valuePattern.startsWith("/")) && valuePattern.lastIndexOf("/") > 0) {
            valueRegex = parseRegex(valuePattern);
          }
          if (namePattern.startsWith("/") && namePattern.lastIndexOf("/") > 0) {
            const regex = parseRegex(namePattern);
            const matchingAttrs = [...element.attributes].filter((attr) => regex.test(attr.name));
            if (!valuePattern) {
              return matchingAttrs.length > 0;
            }
            return matchingAttrs.some((attr) => valueRegex ? valueRegex.test(attr.value) : attr.value === valuePattern);
          } else {
            const value = element.getAttribute(namePattern);
            if (value === null) {
              return false;
            }
            if (!valuePattern) {
              return true;
            }
            return valueRegex ? valueRegex.test(value) : value === valuePattern;
          }
        } else if (selector.name === "matches-css") {
          return selector.argument !== void 0 && matchCSSProperty(element, selector.argument);
        } else if (selector.name === "matches-css-after") {
          return selector.argument !== void 0 && matchCSSProperty(element, selector.argument, "::after");
        } else if (selector.name === "matches-css-before") {
          return selector.argument !== void 0 && matchCSSProperty(element, selector.argument, "::before");
        }
      }
      return false;
    }
    function handleComplexSelector(element, selector) {
      const leftElements = selector.left === void 0 ? [element] : querySelectorAll2(element, selector.left);
      const selectors = selector.right.type === "compound" ? selector.right.compound : [selector.right];
      const results = /* @__PURE__ */ new Set();
      switch (selector.combinator) {
        case " ":
          for (const leftElement of leftElements) {
            for (const child of leftElement.querySelectorAll("*")) {
              for (const result of traverse(child, selectors)) {
                results.add(result);
              }
            }
          }
          break;
        case ">":
          for (const leftElement of leftElements) {
            for (const child of leftElement.children) {
              for (const result of traverse(child, selectors)) {
                results.add(result);
              }
            }
          }
          break;
        case "~":
          for (const leftElement of leftElements) {
            let sibling = leftElement;
            while ((sibling = sibling.nextElementSibling) !== null) {
              for (const result of traverse(sibling, selectors)) {
                results.add(result);
              }
            }
          }
          break;
        case "+":
          for (const leftElement of leftElements) {
            if (leftElement.nextElementSibling === null) {
              continue;
            }
            for (const result of traverse(leftElement.nextElementSibling, selectors)) {
              results.add(result);
            }
          }
          break;
      }
      return Array.from(results);
    }
    function transpose(element, selector) {
      if (selector.type === "pseudo-class") {
        if (selector.name === "upward") {
          if (selector.argument === void 0) {
            return [];
          }
          const argument = stripsWrappingQuotes(selector.argument);
          let parentElement = element;
          let number = Number(argument);
          if (Number.isInteger(number)) {
            if (number <= 0 || number >= 256) {
              return [];
            }
            while ((parentElement = parentElement.parentElement) !== null) {
              if (--number === 0) {
                return [parentElement];
              }
            }
          } else {
            while ((parentElement = parentElement.parentElement) !== null) {
              if (parentElement.matches(argument)) {
                return [parentElement];
              }
            }
          }
          return [];
        } else if (selector.name === "xpath") {
          if (selector.argument === void 0) {
            return [];
          }
          return handleXPathSelector(element, selector.argument);
        }
      }
      return null;
    }
    function traverse(root, selectors) {
      if (selectors.length === 0) {
        return [];
      }
      const traversals = [{ element: root, index: 0 }];
      const results = [];
      while (traversals.length) {
        const traversal = traversals.pop();
        const { element } = traversal;
        let { index } = traversal;
        for (; index < selectors.length; index++) {
          const candidates = transpose(element, selectors[index]);
          const isTransposeOperator = candidates !== null;
          if (isTransposeOperator) {
            traversals.push(...candidates.map((element2) => ({ element: element2, index: index + 1 })));
            break;
          } else if (matches(element, selectors[index]) === false) {
            break;
          }
        }
        if (index === selectors.length && !results.includes(element)) {
          results.push(element);
        }
      }
      return results;
    }
    function isDelegatedPseudoClass(selector) {
      return (
        // `xpath` and `upward` changes the subjective element
        selector.name === "xpath" || selector.name === "upward" || // `matches-path` doesn't depend on the element
        selector.name === "matches-path"
      );
    }
    function isExtendedSelector(selector, insideHasSelector = false) {
      if (selector.type === "id" || selector.type === "class" || selector.type === "type" || selector.type === "attribute") {
        return false;
      }
      if (selector.type === "list") {
        for (const item of selector.list) {
          if (isExtendedSelector(item, insideHasSelector)) {
            return true;
          }
        }
        return false;
      }
      if (selector.type === "compound") {
        for (const item of selector.compound) {
          if (isExtendedSelector(item, insideHasSelector)) {
            return true;
          }
        }
        return false;
      }
      if (selector.type === "complex") {
        if (isExtendedSelector(selector.right, insideHasSelector)) {
          return true;
        } else if (selector.left !== void 0 && isExtendedSelector(selector.left, insideHasSelector)) {
          return true;
        }
        return false;
      }
      if (selector.type === "pseudo-class") {
        if (isDelegatedPseudoClass(selector)) {
          return true;
        }
        if (selector.name === "has") {
          if (selector.subtree === void 0) {
            return false;
          } else if (insideHasSelector) {
            return true;
          }
          return isExtendedSelector(selector.subtree, true);
        }
        return extended_js_1.EXTENDED_PSEUDO_CLASSES.has(selector.name) || selector.subtree !== void 0 && isExtendedSelector(selector.subtree, insideHasSelector);
      }
      return false;
    }
    function querySelectorAll2(element, selector) {
      if (selector.type === "id" || selector.type === "class" || selector.type === "type" || selector.type === "attribute") {
        return Array.from(element.querySelectorAll(selector.content));
      }
      if (selector.type === "list") {
        const results = [];
        for (const item of selector.list) {
          for (const result of querySelectorAll2(element, item)) {
            if (!results.includes(result)) {
              results.push(result);
            }
          }
        }
        return results;
      }
      if (selector.type === "compound") {
        const results = [];
        const [first, ...rest] = selector.compound;
        for (const subjective of querySelectorAll2(element, first)) {
          for (const result of traverse(subjective, rest)) {
            if (!results.includes(result)) {
              results.push(result);
            }
          }
        }
        return results;
      }
      if (selector.type === "complex") {
        return handleComplexSelector(element, selector);
      }
      if (selector.type === "pseudo-class") {
        if (isDelegatedPseudoClass(selector)) {
          return traverse(element, [selector]);
        }
        if (!isExtendedSelector(selector)) {
          return Array.from(element.querySelectorAll(selector.content));
        }
        const results = [];
        for (const subjective of element.querySelectorAll("*")) {
          for (const result of traverse(subjective, [selector])) {
            if (!results.includes(result)) {
              results.push(result);
            }
          }
        }
        return results;
      }
      return [];
    }
    function handlePseudoDirective(element, selector) {
      if (selector.type !== "pseudo-class") {
        return;
      }
      if (selector.name === "remove") {
        element.remove();
      } else if (selector.name === "remove-attr") {
        if (selector.argument === void 0) {
          return;
        } else if (selector.argument.startsWith("/") && selector.argument.endsWith("/")) {
          const regex = parseRegex(selector.argument);
          for (let i = element.attributes.length - 1; i >= 0; i--) {
            const attribute = element.attributes.item(i);
            if (attribute !== null && regex.test(attribute.name)) {
              element.removeAttribute(attribute.name);
            }
          }
        } else {
          return element.removeAttribute(stripsWrappingQuotes(selector.argument));
        }
      } else if (selector.name === "remove-class") {
        if (selector.argument === void 0) {
          return;
        } else if (selector.argument.startsWith("/") && selector.argument.endsWith("/")) {
          const regex = parseRegex(selector.argument);
          for (let i = element.classList.length - 1; i >= 0; i--) {
            const className = element.classList.item(i);
            if (className !== null && regex.test(className)) {
              element.classList.remove(className);
            }
          }
        } else {
          return element.classList.remove(stripsWrappingQuotes(selector.argument));
        }
      }
    }
  }
});

// node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/index.js
var require_commonjs2 = __commonJS({
  "node_modules/@ghostery/adblocker-extended-selectors/dist/commonjs/index.js"(exports2) {
    "use strict";
    var __createBinding = exports2 && exports2.__createBinding || (Object.create ? (function(o, m, k, k2) {
      if (k2 === void 0) k2 = k;
      var desc = Object.getOwnPropertyDescriptor(m, k);
      if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
        desc = { enumerable: true, get: function() {
          return m[k];
        } };
      }
      Object.defineProperty(o, k2, desc);
    }) : (function(o, m, k, k2) {
      if (k2 === void 0) k2 = k;
      o[k2] = m[k];
    }));
    var __exportStar = exports2 && exports2.__exportStar || function(m, exports3) {
      for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports3, p)) __createBinding(exports3, m, p);
    };
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.indexOfPseudoDirective = exports2.destructAST = exports2.classifySelector = exports2.SelectorType = exports2.PSEUDO_ELEMENTS = exports2.PSEUDO_CLASSES = exports2.EXTENDED_PSEUDO_CLASSES = exports2.handlePseudoDirective = exports2.matches = exports2.querySelectorAll = exports2.tokenize = exports2.parse = void 0;
    var parse_js_1 = require_parse();
    Object.defineProperty(exports2, "parse", { enumerable: true, get: function() {
      return parse_js_1.parse;
    } });
    Object.defineProperty(exports2, "tokenize", { enumerable: true, get: function() {
      return parse_js_1.tokenize;
    } });
    var eval_js_1 = require_eval();
    Object.defineProperty(exports2, "querySelectorAll", { enumerable: true, get: function() {
      return eval_js_1.querySelectorAll;
    } });
    Object.defineProperty(exports2, "matches", { enumerable: true, get: function() {
      return eval_js_1.matches;
    } });
    Object.defineProperty(exports2, "handlePseudoDirective", { enumerable: true, get: function() {
      return eval_js_1.handlePseudoDirective;
    } });
    __exportStar(require_types(), exports2);
    var extended_js_1 = require_extended();
    Object.defineProperty(exports2, "EXTENDED_PSEUDO_CLASSES", { enumerable: true, get: function() {
      return extended_js_1.EXTENDED_PSEUDO_CLASSES;
    } });
    Object.defineProperty(exports2, "PSEUDO_CLASSES", { enumerable: true, get: function() {
      return extended_js_1.PSEUDO_CLASSES;
    } });
    Object.defineProperty(exports2, "PSEUDO_ELEMENTS", { enumerable: true, get: function() {
      return extended_js_1.PSEUDO_ELEMENTS;
    } });
    Object.defineProperty(exports2, "SelectorType", { enumerable: true, get: function() {
      return extended_js_1.SelectorType;
    } });
    Object.defineProperty(exports2, "classifySelector", { enumerable: true, get: function() {
      return extended_js_1.classifySelector;
    } });
    Object.defineProperty(exports2, "destructAST", { enumerable: true, get: function() {
      return extended_js_1.destructAST;
    } });
    Object.defineProperty(exports2, "indexOfPseudoDirective", { enumerable: true, get: function() {
      return extended_js_1.indexOfPseudoDirective;
    } });
  }
});

// app/main/page-preload.js
var { contextBridge, ipcRenderer } = require("electron");
var { DOMMonitor, extractFeaturesFromDOM } = require_commonjs();
var { parse: parseSelector, querySelectorAll, matches: selectorMatches } = require_commonjs2();
contextBridge.exposeInMainWorld("aeroPage", {
  isAeroShell: typeof window !== "undefined" && window.location && window.location.protocol === "file:",
  musicSearch: (term, limit) => ipcRenderer.invoke("aero-page:music-search", { term, limit }),
  suggest: (engine, query) => ipcRenderer.invoke("aero-page:suggest", { engine, query }),
  navigateInBrowser: (url) => ipcRenderer.send("aero-page:navigate", { url }),
  openInNewTab: (url) => ipcRenderer.send("aero-page:open-in-new-tab", { url }),
  historyList: () => ipcRenderer.invoke("aero-page:history-list"),
  historyRemove: (id) => ipcRenderer.invoke("aero-page:history-remove", { id }),
  historyClear: () => ipcRenderer.invoke("aero-page:history-clear")
});
try {
  (function shieldContent() {
    const STYLE_ELEMENT_ID = "aero-shield-styles";
    const STYLE_MARKER = "/*aero-shield*/";
    let active = null;
    let appliedAstIds = /* @__PURE__ */ new Set();
    let pendingFeatures = null;
    let round = 0;
    function injectStyles(css) {
      if (!css) return;
      try {
        let el = document.getElementById(STYLE_ELEMENT_ID);
        if (!el) {
          el = document.createElement("style");
          el.id = STYLE_ELEMENT_ID;
          (document.head || document.documentElement).appendChild(el);
        }
        if (!el.textContent.startsWith(STYLE_MARKER)) {
          el.textContent = STYLE_MARKER + css + "\n" + el.textContent;
        } else {
          const rest = el.textContent.slice(el.textContent.indexOf("\n") + 1);
          el.textContent = STYLE_MARKER + css + "\n" + rest;
        }
      } catch {
      }
    }
    function hideElement(el, remove) {
      try {
        if (!el || !el.ownerDocument) return;
        if (remove) {
          el.remove();
        } else {
          el.style.setProperty("display", "none", "important");
        }
      } catch {
      }
    }
    function applyExtended(extended) {
      if (!Array.isArray(extended) || !extended.length || !document.documentElement) return;
      for (const entry of extended) {
        try {
          if (!entry || !entry.ast) continue;
          if (appliedAstIds.has(entry.id)) continue;
          appliedAstIds.add(entry.id);
          const ast = parseSelector(entry.ast);
          if (!ast) continue;
          const remove = entry.attribute === "remove";
          const found = querySelectorAll(document, ast);
          for (const el of found) hideElement(el, remove);
        } catch {
        }
      }
    }
    function checkNewElements(elements) {
      if (!elements || !elements.length) return;
      try {
        for (const el of elements) {
          for (const entry of lastExtended) {
            try {
              const ast = parsedAstCache.get(entry.id) || (parsedAstCache.set(entry.id, parseSelector(entry.ast)), parsedAstCache.get(entry.id));
              if (ast && selectorMatches(el, ast)) hideElement(el, entry.attribute === "remove");
            } catch {
            }
          }
        }
      } catch {
      }
    }
    const parsedAstCache = /* @__PURE__ */ new Map();
    let lastExtended = [];
    async function sendRound(features, lifecycle) {
      try {
        const response = await ipcRenderer.invoke("aero-blocker:cosmetics", {
          url: window.location.href,
          lifecycle,
          ancestors: [],
          ...features
        });
        if (!response || response.paused) {
          active = false;
          return;
        }
        active = response.active !== false;
        if (active) {
          injectStyles(response.styles);
          if (Array.isArray(response.extended)) {
            lastExtended = response.extended;
            applyExtended(response.extended);
          }
        }
      } catch {
      }
    }
    function initialRound() {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => runStart(), { once: true });
      } else {
        runStart();
      }
    }
    function runStart() {
      try {
        const features = extractFeaturesFromDOM([document.documentElement]);
        sendRound(features, "start");
        startMonitor();
      } catch {
        startMonitor();
      }
    }
    function startMonitor() {
      try {
        const monitor = new DOMMonitor((update) => {
          try {
            if (!active) return;
            if (update && update.type === "elements") {
              checkNewElements(update.elements);
            } else if (update && update.ids && update.classes && update.hrefs) {
              pendingFeatures = update;
              if (round === 0) {
                round += 1;
                const flush = () => {
                  const next = pendingFeatures;
                  pendingFeatures = null;
                  round = 0;
                  if (next) sendRound(next, "dom-update");
                };
                setTimeout(flush, 120);
              }
            }
          } catch {
          }
        });
        monitor.start(window);
      } catch {
      }
    }
    if (window.location.protocol !== "aero:") {
      initialRound();
    }
  })();
} catch {
}
