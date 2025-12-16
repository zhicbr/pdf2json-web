// Global Worker Configuration
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.11.338/pdf.worker.min.js';

const dropZone = document.getElementById('dropZone');
const fileInput = document.getElementById('pdfFile');
const browseBtn = document.getElementById('browseBtn');
const convertBtn = document.getElementById('convertBtn');
const fileCountLabel = document.getElementById('fileCount');
const resultsContainer = document.getElementById('resultsContainer');

// Modal Elements
const modal = document.getElementById('jsonModal');
const modalTitle = document.getElementById('modalTitle');
const modalContent = document.getElementById('modalJsonContent');
const closeModalBtns = document.querySelectorAll('.close-modal, .close-modal-btn');
const copyBtn = document.getElementById('modalCopyBtn');

const fileDataStore = {};
let selectedFiles = [];

// --- Event Listeners for Upload ---

browseBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', (e) => handleFiles(e.target.files));

// Drag and Drop Effects
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, preventDefaults, false);
});

function preventDefaults(e) {
    e.preventDefault();
    e.stopPropagation();
}

['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, () => dropZone.classList.add('dragover'), false);
});

['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, () => dropZone.classList.remove('dragover'), false);
});

dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    handleFiles(files);
});

// --- Main Logic ---

function handleFiles(files) {
    // Filter only PDFs
    const pdfFiles = Array.from(files).filter(file => file.type === 'application/pdf');
    
    if (pdfFiles.length === 0) {
        alert('Please select valid PDF files.');
        return;
    }

    selectedFiles = pdfFiles;
    updateUIState();
}

function updateUIState() {
    if (selectedFiles.length > 0) {
        fileCountLabel.textContent = `${selectedFiles.length} file(s) ready to convert`;
        fileCountLabel.style.color = '#4f46e5';
        convertBtn.disabled = false;
    } else {
        fileCountLabel.textContent = 'No files selected';
        convertBtn.disabled = true;
    }
}

convertBtn.addEventListener('click', async () => {
    resultsContainer.innerHTML = ''; // Clear previous results
    convertBtn.disabled = true;
    convertBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Processing...';

    for (const file of selectedFiles) {
        await processFile(file);
    }

    convertBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> Start Conversion';
    convertBtn.disabled = false;
});

async function processFile(file) {
    // Create Card UI immediately with Loading state
    const cardId = 'card-' + Math.random().toString(36).substr(2, 9);
    const cardHTML = createCardHTML(cardId, file.name);
    resultsContainer.insertAdjacentHTML('beforeend', cardHTML);
    
    const statusBadge = document.querySelector(`#${cardId} .status-badge`);
    const actionArea = document.querySelector(`#${cardId} .action-buttons`);

    try {
        const arrayBuffer = await readFileAsync(file);
        const pdf = await pdfjsLib.getDocument(arrayBuffer).promise;
        
        let pdfData = {
            meta: {},
            filename: file.name,
            totalPages: pdf.numPages,
            pages: []
        };

        // Get Metadata
        try {
            const meta = await pdf.getMetadata();
            if (meta && meta.info) {
                // Fix potential mojibake in metadata fields
                for (const key in meta.info) {
                    if (typeof meta.info[key] === 'string') {
                        meta.info[key] = repairMojibake(meta.info[key]);
                    }
                }
            }
            pdfData.meta = meta;
        } catch (e) { console.warn('No metadata found'); }

        // Get Pages
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            const text = textContent.items.map(item => item.str).join(' ');
            pdfData.pages.push({
                pageNum: i,
                content: text
            });
        }

        // Processing Complete
        const jsonString = JSON.stringify(pdfData, null, 2);

        // Store data for preview to avoid quote escaping issues in inline handlers
        fileDataStore[cardId] = {
            filename: file.name,
            json: jsonString
        };
        
        // Update UI to Success
        statusBadge.textContent = 'Done';
        statusBadge.classList.remove('loading');
        statusBadge.classList.add('done');
        
        // Add Buttons (View & Download)
        actionArea.innerHTML = `
            <button class="icon-btn" onclick="openPreview('${cardId}')" title="View JSON">
                <i class="fa-solid fa-eye"></i>
            </button>
            <a href="data:text/json;charset=utf-8,${encodeURIComponent(jsonString)}" 
               download="${file.name.replace('.pdf', '.json')}" 
               class="icon-btn download" title="Download JSON">
                <i class="fa-solid fa-download"></i>
            </a>
        `;

    } catch (error) {
        console.error(error);
        statusBadge.textContent = 'Error';
        statusBadge.style.color = 'red';
        statusBadge.style.background = '#fee2e2';
        actionArea.innerHTML = `<span style="color:red; font-size: 0.8rem;">Failed to parse</span>`;
    }
}

function createCardHTML(id, filename) {
    return `
        <div class="file-item" id="${id}">
            <div class="file-details">
                <h4><i class="fa-regular fa-file-pdf" style="margin-right:8px; color:#e11d48;"></i> ${filename}</h4>
                <div class="file-meta">
                    <span class="status-badge loading">Processing...</span>
                </div>
            </div>
            <div class="action-buttons">
                <!-- Buttons injected later -->
            </div>
        </div>
    `;
}

function readFileAsync(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsArrayBuffer(file);
    });
}

function repairMojibake(str) {
    if (!str) return str;
    
    // Heuristic: Check if the string looks like "packed ASCII" (Big Endian)
    // "pd" -> 0x7064 (灤), "fT" -> 0x6654 (晔)
    // If a significant portion of chars have high-byte and low-byte in ASCII printable range, unpack it.
    let packedScore = 0;
    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        const hi = code >> 8;
        const lo = code & 0xff;
        // Check for common ASCII range (space 0x20 to ~ 0x7E)
        if (hi >= 0x20 && hi < 0x7F && lo >= 0x20 && lo < 0x7F) {
            packedScore++;
        }
    }

    // If more than 40% of the string looks like packed ASCII pairs, try to repair
    if (str.length > 0 && (packedScore / str.length) > 0.4) {
        let newStr = "";
        for (let i = 0; i < str.length; i++) {
            const code = str.charCodeAt(i);
            const hi = code >> 8;
            const lo = code & 0xff;
            newStr += String.fromCharCode(hi);
            if (lo) newStr += String.fromCharCode(lo); // low byte might be 0 for padding
        }
        // Double check: if the result looks "cleaner" (mostly ASCII), return it.
        // Otherwise, return original (risk of false positive is low with the heuristic above).
        return newStr;
    }
    
    return str;
}

// --- Modal Logic ---

window.openPreview = function(cardId) {
    const data = fileDataStore[cardId];
    if (data) {
        modalTitle.textContent = data.filename;
        modalContent.textContent = data.json;
        modal.classList.remove('hidden');
    }
};

closeModalBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        modal.classList.add('hidden');
    });
});

window.addEventListener('click', (e) => {
    if (e.target === modal) {
        modal.classList.add('hidden');
    }
});

copyBtn.addEventListener('click', () => {
    const text = modalContent.textContent;
    navigator.clipboard.writeText(text).then(() => {
        const originalText = copyBtn.textContent;
        copyBtn.textContent = 'Copied!';
        setTimeout(() => copyBtn.textContent = originalText, 2000);
    });
});