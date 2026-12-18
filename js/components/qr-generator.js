/*!
 * E-Bulsa — Standards-Compliant ISO/IEC 18004 QR Code Generator Component
 * • Pure Vanilla JS Reed-Solomon GF(256) Error Correction (Level M, Versions 1–6)
 * • Automatically encodes the live published E-Bulsa website URL when deployed (GitHub Pages, Vercel, Netlify, Custom Domain)
 * • Supports SVG rendering, custom published URL override, Copy Link, and high-res 1024px PNG QR download
 */
(function (global) {
    'use strict';

    const URL_STORAGE_KEY = 'ebulsa_published_url';
    const DEFAULT_PUBLISHED_URL = 'https://ebulsa.app/';

    // ISO/IEC 18004 Level M (15% error correction) table for Versions 1..6
    const VERSION_TABLE_M = [
        null,
        { size: 21, totalData: 16,  ecPerBlock: 10, blocks: 1, align: [] },
        { size: 25, totalData: 28,  ecPerBlock: 16, blocks: 1, align: [6, 18] },
        { size: 29, totalData: 44,  ecPerBlock: 26, blocks: 1, align: [6, 22] },
        { size: 33, totalData: 64,  ecPerBlock: 18, blocks: 2, align: [6, 26] },
        { size: 37, totalData: 86,  ecPerBlock: 24, blocks: 2, align: [6, 30] },
        { size: 41, totalData: 108, ecPerBlock: 16, blocks: 4, align: [6, 34] }
    ];

    // GF(256) log/exp tables (primitive polynomial 0x11D)
    const GF_EXP = new Uint8Array(512);
    const GF_LOG = new Uint8Array(256);
    (() => {
        let x = 1;
        for (let i = 0; i < 255; i++) {
            GF_EXP[i] = x;
            GF_LOG[x] = i;
            x <<= 1;
            if (x & 0x100) x ^= 0x11D;
        }
        for (let i = 255; i < 512; i++) {
            GF_EXP[i] = GF_EXP[i - 255];
        }
    })();

    function gfMul(a, b) {
        if (a === 0 || b === 0) return 0;
        return GF_EXP[GF_LOG[a] + GF_LOG[b]];
    }

    function rsGeneratorPoly(degree) {
        let poly = new Uint8Array([1]);
        for (let i = 0; i < degree; i++) {
            const next = new Uint8Array(poly.length + 1);
            const root = GF_EXP[i];
            for (let j = 0; j < poly.length; j++) {
                next[j] ^= poly[j];
                next[j + 1] ^= gfMul(poly[j], root);
            }
            poly = next;
        }
        return poly;
    }

    function rsEncode(dataBytes, ecLen) {
        const gen = rsGeneratorPoly(ecLen);
        const rem = new Uint8Array(ecLen);
        for (let i = 0; i < dataBytes.length; i++) {
            const factor = dataBytes[i] ^ rem[0];
            for (let j = 0; j < ecLen - 1; j++) {
                rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
            }
            rem[ecLen - 1] = gfMul(gen[ecLen], factor);
        }
        return rem;
    }

    function encodeUTF8(str) {
        if (typeof TextEncoder !== 'undefined') {
            return Array.from(new TextEncoder().encode(str));
        }
        const out = [];
        for (let i = 0; i < str.length; i++) {
            out.push(str.charCodeAt(i) & 0xFF);
        }
        return out;
    }

    function pickVersion(byteLen) {
        for (let v = 1; v <= 6; v++) {
            // Byte mode overhead: 4-bit mode + 8-bit length = 12 bits -> max totalData - 2 bytes
            if (byteLen <= VERSION_TABLE_M[v].totalData - 2) {
                return v;
            }
        }
        return 6;
    }

    function buildCodewords(bytes, vInfo) {
        const bits = [];
        const pushBits = (val, count) => {
            for (let i = count - 1; i >= 0; i--) {
                bits.push((val >> i) & 1);
            }
        };

        const payload = bytes.slice(0, vInfo.totalData - 2);
        pushBits(0b0100, 4); // Byte mode indicator
        pushBits(payload.length, 8);
        for (let i = 0; i < payload.length; i++) {
            pushBits(payload[i], 8);
        }

        const maxBits = vInfo.totalData * 8;
        const term = Math.min(4, maxBits - bits.length);
        pushBits(0, term);
        while (bits.length % 8 !== 0) bits.push(0);

        const dataWords = [];
        for (let i = 0; i < bits.length; i += 8) {
            let b = 0;
            for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
            dataWords.push(b);
        }

        const pads = [0xEC, 0x11];
        let padIdx = 0;
        while (dataWords.length < vInfo.totalData) {
            dataWords.push(pads[padIdx % 2]);
            padIdx++;
        }

        const blockSize = vInfo.totalData / vInfo.blocks;
        const dataBlocks = [];
        const ecBlocks = [];
        for (let b = 0; b < vInfo.blocks; b++) {
            const slice = Uint8Array.from(dataWords.slice(b * blockSize, (b + 1) * blockSize));
            dataBlocks.push(slice);
            ecBlocks.push(rsEncode(slice, vInfo.ecPerBlock));
        }

        const interleaved = [];
        for (let i = 0; i < blockSize; i++) {
            for (let b = 0; b < vInfo.blocks; b++) {
                interleaved.push(dataBlocks[b][i]);
            }
        }
        for (let i = 0; i < vInfo.ecPerBlock; i++) {
            for (let b = 0; b < vInfo.blocks; b++) {
                interleaved.push(ecBlocks[b][i]);
            }
        }
        return interleaved;
    }

    function placeFinder(matrix, reserved, r0, c0, size) {
        for (let dr = -1; dr <= 7; dr++) {
            for (let dc = -1; dc <= 7; dc++) {
                const r = r0 + dr;
                const c = c0 + dc;
                if (r < 0 || c < 0 || r >= size || c >= size) continue;
                const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
                const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
                matrix[r][c] = (inOuter && (onBorder || inCore)) ? 1 : 0;
                reserved[r][c] = true;
            }
        }
    }

    function placeAlignment(matrix, reserved, rCenter, cCenter) {
        for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
                const r = rCenter + dr;
                const c = cCenter + dc;
                const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
                matrix[r][c] = dark ? 1 : 0;
                reserved[r][c] = true;
            }
        }
    }

    function writeFormatBits(matrix, size, maskPattern) {
        // Level M = 00 -> 5-bit data = (0b00 << 3) | maskPattern
        const data = maskPattern & 0x7;
        let rem = data << 10;
        for (let i = 14; i >= 10; i--) {
            if ((rem >> i) & 1) rem ^= (0x537 << (i - 10));
        }
        const format = ((data << 10) | rem) ^ 0x5412;
        const bit = (idx) => (format >> idx) & 1;

        // Top-left copy (MSB bit 14 -> LSB bit 0)
        const tlCoords = [
            [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
            [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
        ];
        for (let i = 0; i < 15; i++) {
            const [r, c] = tlCoords[i];
            matrix[r][c] = bit(14 - i);
        }

        // Bottom-left & Top-right split copy
        for (let i = 0; i < 7; i++) {
            matrix[size - 1 - i][8] = bit(14 - i);
        }
        for (let i = 0; i < 8; i++) {
            matrix[8][size - 8 + i] = bit(7 - i);
        }
        matrix[size - 8][8] = 1; // Dark module
    }

    function maskCond(mask, r, c) {
        switch (mask) {
            case 0: return (r + c) % 2 === 0;
            case 1: return r % 2 === 0;
            case 2: return c % 3 === 0;
            case 3: return (r + c) % 3 === 0;
            case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
            case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
            case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
            default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        }
    }

    function scoreMatrix(m, size) {
        let penalty = 0;
        // Rule 1: Runs of 5+ identical modules
        for (let r = 0; r < size; r++) {
            let run = 1;
            for (let c = 1; c < size; c++) {
                if (m[r][c] === m[r][c - 1]) {
                    run++;
                    if (run === 5) penalty += 3;
                    else if (run > 5) penalty += 1;
                } else {
                    run = 1;
                }
            }
        }
        for (let c = 0; c < size; c++) {
            let run = 1;
            for (let r = 1; r < size; r++) {
                if (m[r][c] === m[r - 1][c]) {
                    run++;
                    if (run === 5) penalty += 3;
                    else if (run > 5) penalty += 1;
                } else {
                    run = 1;
                }
            }
        }
        // Rule 2: 2x2 blocks
        for (let r = 0; r < size - 1; r++) {
            for (let c = 0; c < size - 1; c++) {
                const v = m[r][c];
                if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) {
                    penalty += 3;
                }
            }
        }
        return penalty;
    }

    function generateMatrix(text) {
        const bytes = encodeUTF8(String(text || DEFAULT_PUBLISHED_URL));
        const ver = pickVersion(bytes.length);
        const vInfo = VERSION_TABLE_M[ver];
        const size = vInfo.size;

        const base = Array.from({ length: size }, () => new Uint8Array(size));
        const reserved = Array.from({ length: size }, () => new Array(size).fill(false));

        placeFinder(base, reserved, 0, 0, size);
        placeFinder(base, reserved, 0, size - 7, size);
        placeFinder(base, reserved, size - 7, 0, size);

        // Alignment patterns (skip corners overlapping finder patterns)
        const ap = vInfo.align;
        for (let i = 0; i < ap.length; i++) {
            for (let j = 0; j < ap.length; j++) {
                if ((i === 0 && j === 0) || (i === 0 && j === ap.length - 1) || (i === ap.length - 1 && j === 0)) {
                    continue;
                }
                placeAlignment(base, reserved, ap[i], ap[j]);
            }
        }

        // Timing patterns
        for (let i = 8; i < size - 8; i++) {
            const bit = (i % 2 === 0) ? 1 : 0;
            if (!reserved[6][i]) { base[6][i] = bit; reserved[6][i] = true; }
            if (!reserved[i][6]) { base[i][6] = bit; reserved[i][6] = true; }
        }

        // Reserve format info & dark module slots
        for (let i = 0; i <= 8; i++) {
            if (i < size) {
                reserved[8][i] = true;
                reserved[i][8] = true;
            }
        }
        for (let i = 0; i < 8; i++) {
            reserved[size - 1 - i][8] = true;
            reserved[8][size - 8 + i] = true;
        }

        // Zigzag codeword bit placement
        const codewords = buildCodewords(bytes, vInfo);
        const bitStream = [];
        for (let i = 0; i < codewords.length; i++) {
            for (let b = 7; b >= 0; b--) {
                bitStream.push((codewords[i] >> b) & 1);
            }
        }

        let bitIdx = 0;
        let upward = true;
        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5; // Skip vertical timing column
            for (let step = 0; step < size; step++) {
                const r = upward ? (size - 1 - step) : step;
                for (let dx = 0; dx < 2; dx++) {
                    const c = right - dx;
                    if (!reserved[r][c]) {
                        base[r][c] = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
                    }
                }
            }
            upward = !upward;
        }

        // Evaluate all 8 masks and choose lowest penalty
        let bestMatrix = null;
        let bestScore = Infinity;

        for (let mask = 0; mask < 8; mask++) {
            const candidate = base.map((row) => Uint8Array.from(row));
            for (let r = 0; r < size; r++) {
                for (let c = 0; c < size; c++) {
                    if (!reserved[r][c] && maskCond(mask, r, c)) {
                        candidate[r][c] ^= 1;
                    }
                }
            }
            writeFormatBits(candidate, size, mask);
            const score = scoreMatrix(candidate, size);
            if (score < bestScore) {
                bestScore = score;
                bestMatrix = candidate;
            }
        }

        return { matrix: bestMatrix, size };
    }

    /**
     * Resolves the real publishable E-Bulsa Website URL:
     * 1. If deployed on http:// or https:// (GitHub Pages, Vercel, Netlify, custom domain),
     *    automatically detects the live published root URL!
     * 2. Otherwise checks user-configured published URL or clean default.
     */
    function getWebsiteUrl() {
        try {
            const custom = localStorage.getItem(URL_STORAGE_KEY);
            if (custom && /^https?:\/\//i.test(custom.trim())) {
                return custom.trim();
            }
        } catch (_) { /* ignore */ }

        const host = (window.location && window.location.hostname) || '';
        const isLocalDev = !host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
        if (!isLocalDev && window.location && /^https?:$/i.test(window.location.protocol)) {
            const href = window.location.href.split('#')[0].split('?')[0];
            // Normalize /pages/xyz.html or /index.html to clean root published URL
            return href
                .replace(/\/pages\/[^/]*$/i, '/')
                .replace(/\/index\.html$/i, '/');
        }

        return DEFAULT_PUBLISHED_URL;
    }

    function setCustomPublishedUrl(url) {
        const clean = String(url || '').trim();
        try {
            if (!clean) {
                localStorage.removeItem(URL_STORAGE_KEY);
            } else {
                const normalized = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
                localStorage.setItem(URL_STORAGE_KEY, normalized);
            }
        } catch (_) { /* ignore */ }
        refreshAllQRTargets();
    }

    function renderToSVG(svgEl, text) {
        if (!svgEl) return;
        const payload = text || getWebsiteUrl();
        const { matrix, size } = generateMatrix(payload);
        const quiet = 2;
        const total = size + quiet * 2;

        let pathD = '';
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (matrix[r][c]) {
                    pathD += `M${c + quiet},${r + quiet}h1v1h-1z`;
                }
            }
        }

        // Small center E-Bulsa sapphire accent badge (within Level M 15% error correction tolerance!)
        const badgeSize = Math.max(4.2, Math.round(size * 0.125 * 10) / 10);
        const badgePos = ((total - badgeSize) * 0.5).toFixed(2);
        const innerPos = (Number(badgePos) + 0.55).toFixed(2);
        const innerSize = (badgeSize - 1.1).toFixed(2);

        svgEl.setAttribute('viewBox', `0 0 ${total} ${total}`);
        svgEl.setAttribute('role', 'img');
        svgEl.setAttribute('aria-label', `Scannable E-Bulsa Website QR Code: ${payload}`);
        svgEl.setAttribute('data-qr-payload', payload);
        svgEl.innerHTML =
            `<rect width="${total}" height="${total}" rx="2.2" fill="#FFFFFF"/>` +
            `<path d="${pathD}" fill="#040C28" shape-rendering="crispEdges"/>` +
            `<rect x="${badgePos}" y="${badgePos}" width="${badgeSize}" height="${badgeSize}" rx="1.2" fill="#FFFFFF"/>` +
            `<rect x="${innerPos}" y="${innerPos}" width="${innerSize}" height="${innerSize}" rx="0.95" fill="#0D62F2"/>` +
            `<circle cx="${(total * 0.5).toFixed(2)}" cy="${(total * 0.5).toFixed(2)}" r="${(badgeSize * 0.16).toFixed(2)}" fill="#7CF4FF"/>`;
    }

    function downloadQRPng(text, filename = 'ebulsa-website-qr.png') {
        const payload = text || getWebsiteUrl();
        const { matrix, size } = generateMatrix(payload);
        const quiet = 4;
        const total = size + quiet * 2;
        const pxSize = 1024;
        const cell = pxSize / total;

        const canvas = document.createElement('canvas');
        canvas.width = pxSize;
        canvas.height = pxSize;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, pxSize, pxSize);

        ctx.fillStyle = '#040C28';
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (matrix[r][c]) {
                    const x = Math.floor((c + quiet) * cell);
                    const y = Math.floor((r + quiet) * cell);
                    const w = Math.ceil((c + quiet + 1) * cell) - x;
                    const h = Math.ceil((r + quiet + 1) * cell) - y;
                    ctx.fillRect(x, y, w, h);
                }
            }
        }

        // Crisp center E-Bulsa jewel mark
        const bCells = size * 0.125;
        const bx = (total - bCells) * 0.5 * cell;
        const bw = bCells * cell;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, bx, bw, bw, 22);
        else ctx.rect(bx, bx, bw, bw);
        ctx.fill();

        const pad = cell * 0.55;
        ctx.fillStyle = '#0D62F2';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx + pad, bx + pad, bw - pad * 2, bw - pad * 2, 16);
        else ctx.rect(bx + pad, bx + pad, bw - pad * 2, bw - pad * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `800 ${Math.round(bw * 0.48)}px "Plus Jakarta Sans", "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('E', pxSize * 0.5, pxSize * 0.5 + 2);

        const link = document.createElement('a');
        link.download = filename;
        link.href = canvas.toDataURL('image/png');
        document.body.appendChild(link);
        link.click();
        link.remove();
    }

    function refreshAllQRTargets() {
        const url = getWebsiteUrl();
        document.querySelectorAll('[data-ebulsa-qr]').forEach((svg) => {
            const customPayload = svg.getAttribute('data-qr-custom');
            renderToSVG(svg, customPayload || url);
        });
        document.querySelectorAll('[data-ebulsa-site-url]').forEach((el) => {
            el.textContent = url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
        });
    }

    function buildReceivePayload({ uid, phone, amount }) {
        const cleanUid = String(uid || 'guest').trim().replace(/[:\s]/g, '');
        let cleanPhone = String(phone || '').replace(/\D/g, '');
        if (cleanPhone.startsWith('639') && cleanPhone.length === 12) cleanPhone = '0' + cleanPhone.slice(2);
        else if (cleanPhone.startsWith('9') && cleanPhone.length === 10) cleanPhone = '0' + cleanPhone;
        const base = `EBULSA:v1:${cleanUid}:${cleanPhone || '09000000000'}`;
        const numAmt = Number(amount);
        if (Number.isFinite(numAmt) && numAmt > 0) {
            return `${base}:amt=${numAmt.toFixed(2)}`;
        }
        return base;
    }

    function parseEBulsaQrPayload(rawText) {
        const txt = String(rawText || '').trim();
        if (!txt) return { ok: false, error: 'Empty QR code payload.' };

        // Standard structured format: EBULSA:v1:<uid>:<phone>[:amt=<amount>]
        if (/^EBULSA:v1:/i.test(txt)) {
            const parts = txt.split(':');
            const uid = (parts[2] || '').trim();
            const phone = (parts[3] || '').trim();
            let amount = null;
            for (let i = 4; i < parts.length; i++) {
                if (/^amt=/i.test(parts[i])) {
                    const parsedAmt = parseFloat(parts[i].slice(4));
                    if (Number.isFinite(parsedAmt) && parsedAmt > 0) amount = parsedAmt;
                }
            }
            if (!uid && !phone) {
                return { ok: false, error: 'Invalid E-Bulsa QR code payload.' };
            }
            return { ok: true, format: 'EBULSA_V1', uid, phone, amount, raw: txt };
        }

        // Also support raw PH mobile or ebulsa.ph/pay/<handle> QR links gracefully
        const digits = txt.replace(/\D/g, '');
        if (/^(09\d{9}|639\d{9})$/.test(digits)) {
            const phone = digits.startsWith('639') ? '0' + digits.slice(2) : digits;
            return { ok: true, format: 'PH_MOBILE', uid: '', phone, amount: null, raw: txt };
        }
        const payMatch = txt.match(/ebulsa\.ph\/pay\/([a-z0-9._-]+)/i);
        if (payMatch) {
            return { ok: true, format: 'HANDLE_LINK', uid: '', phone: '', handle: `@${payMatch[1].toLowerCase()}.ebulsa`, amount: null, raw: txt };
        }

        return { ok: false, error: 'QR code is not a valid E-Bulsa payment code (expected EBULSA:v1:...).' };
    }

    function downloadReceiveQrPng({ payload, displayName = 'E-Bulsa Member', phoneDisplay = '', amountLabel = '', filename = 'ebulsa-my-qr.png' }) {
        const { matrix, size } = generateMatrix(payload);
        const quiet = 4;
        const total = size + quiet * 2;
        const qrPx = 860;
        const cell = qrPx / total;
        const cardW = 1024;
        const cardH = 1220;

        const canvas = document.createElement('canvas');
        canvas.width = cardW;
        canvas.height = cardH;
        const ctx = canvas.getContext('2d');

        // Deep Navy Flagship Card Background
        const grad = ctx.createLinearGradient(0, 0, cardW, cardH);
        grad.addColorStop(0, '#0F172A');
        grad.addColorStop(1, '#072252');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, cardW, cardH);

        // Top Yellow/Cyan Accent Strip
        const stripGrad = ctx.createLinearGradient(0, 0, cardW, 0);
        stripGrad.addColorStop(0, '#21B1FF');
        stripGrad.addColorStop(0.55, '#FFD800');
        stripGrad.addColorStop(1, '#FF218C');
        ctx.fillStyle = stripGrad;
        ctx.fillRect(0, 0, cardW, 14);

        // Header Copy
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 44px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('E-Bulsa Pay · Scan to Send', cardW / 2, 86);

        ctx.fillStyle = '#FFD800';
        ctx.font = '700 28px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        ctx.fillText(displayName + (phoneDisplay ? ` · ${phoneDisplay}` : ''), cardW / 2, 134);

        // White QR Backing Frame
        const qrX = (cardW - qrPx) / 2;
        const qrY = 174;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(qrX - 24, qrY - 24, qrPx + 48, qrPx + 48, 36);
        else ctx.rect(qrX - 24, qrY - 24, qrPx + 48, qrPx + 48);
        ctx.fill();

        // QR Modules
        ctx.fillStyle = '#0F172A';
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (matrix[r][c]) {
                    const x = Math.floor(qrX + (c + quiet) * cell);
                    const y = Math.floor(qrY + (r + quiet) * cell);
                    const w = Math.ceil(qrX + (c + quiet + 1) * cell) - x;
                    const h = Math.ceil(qrY + (r + quiet + 1) * cell) - y;
                    ctx.fillRect(x, y, w, h);
                }
            }
        }

        // Center Jewel Badge
        const bCells = size * 0.125;
        const bx = qrX + (total - bCells) * 0.5 * cell;
        const by = qrY + (total - bCells) * 0.5 * cell;
        const bw = bCells * cell;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, by, bw, bw, 18);
        else ctx.rect(bx, by, bw, bw);
        ctx.fill();

        const pad = cell * 0.55;
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx + pad, by + pad, bw - pad * 2, bw - pad * 2, 14);
        else ctx.rect(bx + pad, by + pad, bw - pad * 2, bw - pad * 2);
        ctx.fill();

        ctx.fillStyle = '#FFD800';
        ctx.font = `800 ${Math.round(bw * 0.48)}px "Plus Jakarta Sans", "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('E', qrX + qrPx * 0.5, qrY + qrPx * 0.5 + 2);

        // Footer Request Amount / Payload
        ctx.textBaseline = 'alphabetic';
        if (amountLabel) {
            ctx.fillStyle = '#21B1FF';
            ctx.font = '800 34px "Plus Jakarta Sans", "Segoe UI", sans-serif';
            ctx.fillText(`Requested Amount: ${amountLabel}`, cardW / 2, 1118);
        }
        ctx.fillStyle = '#94A3B8';
        ctx.font = '600 22px monospace';
        ctx.fillText(payload, cardW / 2, 1168);

        const link = document.createElement('a');
        link.download = filename;
        link.href = canvas.toDataURL('image/png');
        document.body.appendChild(link);
        link.click();
        link.remove();
    }

    global.EBulsaQR = {
        generateMatrix,
        getWebsiteUrl,
        setCustomPublishedUrl,
        buildReceivePayload,
        parseEBulsaQrPayload,
        renderToSVG,
        downloadQRPng,
        downloadReceiveQrPng,
        refreshAllQRTargets
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', refreshAllQRTargets);
    } else {
        refreshAllQRTargets();
    }
})(window);
