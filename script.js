// API Configuration
const API_CONFIG = {
    baseURL: "http://localhost:5000",
    fallbackURL: "http://172.18.9.200:5000",
    timeout: 30000,
    retries: 3
};

// Enhanced fetch function with URL fallback
async function enhancedFetch(endpoint, options = {}) {
    let lastError;
    
    const urls = [API_CONFIG.baseURL, API_CONFIG.fallbackURL];
    
    for (let urlIndex = 0; urlIndex < urls.length; urlIndex++) {
        const baseURL = urls[urlIndex];
        
        for (let attempt = 1; attempt <= API_CONFIG.retries; attempt++) {
            try {
                const fullURL = `${baseURL}${endpoint}`;
                console.log(`Attempt ${attempt} to ${fullURL}`);
                
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), API_CONFIG.timeout);
                
                const response = await fetch(fullURL, {
                    ...options,
                    signal: controller.signal,
                    headers: {
                        'Content-Type': 'application/json',
                        ...options.headers,
                    },
                });
                
                clearTimeout(timeoutId);
                
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                }
                
                return response;
                
            } catch (error) {
                lastError = error;
                console.warn(`Attempt ${attempt} failed:`, error);
                
                if (attempt < API_CONFIG.retries) {
                    await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
                }
            }
        }
    }
    
    throw lastError;
}

// State Management
let state = {
    sessionId: null,
    pdfText: '',
    summary: '',
    audio: null,
    isPlaying: false,
    currentFile: null
};

// DOM Elements
const elements = {
    apiStatus: document.getElementById('apiStatus'),
    themeToggle: document.getElementById('themeToggle'),
    uploadArea: document.getElementById('uploadArea'),
    fileInput: document.getElementById('fileInput'),
    fileInfo: document.getElementById('fileInfo'),
    fileName: document.getElementById('fileName'),
    fileMeta: document.getElementById('fileMeta'),
    removeFile: document.getElementById('removeFile'),
    extractBtn: document.getElementById('extractBtn'),
    summarizeBtn: document.getElementById('summarizeBtn'),
    audioBtn: document.getElementById('audioBtn'),
    clearBtn: document.getElementById('clearBtn'),
    copySummary: document.getElementById('copySummary'),
    extractedText: document.getElementById('extractedText'),
    summaryText: document.getElementById('summaryText'),
    wordCount: document.getElementById('wordCount'),
    readTime: document.getElementById('readTime'),
    audioContent: document.getElementById('audioContent'),
    audioPlaceholder: document.getElementById('audioPlaceholder'),
    audioPlayer: document.getElementById('audioPlayer'),
    audioTitle: document.getElementById('audioTitle'),
    audioStatus: document.getElementById('audioStatus'),
    progressBar: document.getElementById('progressBar'),
    currentTime: document.getElementById('currentTime'),
    totalTime: document.getElementById('totalTime'),
    playBtn: document.getElementById('playBtn'),
    pauseBtn: document.getElementById('pauseBtn'),
    stopBtn: document.getElementById('stopBtn'),
    muteBtn: document.getElementById('muteBtn'),
    volumeSlider: document.getElementById('volumeSlider'),
    loadingModal: document.getElementById('loadingModal'),
    loadingTitle: document.getElementById('loadingTitle'),
    loadingMessage: document.getElementById('loadingMessage')
};

// Initialize Application
class SmartPDFReader {
    constructor() {
        this.init();
    }

    init() {
        this.checkBackendConnection();
        this.setupEventListeners();
        this.loadThemePreference();
    }

    async checkBackendConnection() {
        try {
            this.updateApiStatus('checking', 'Checking backend...');
            
            const response = await enhancedFetch('/api/health');
            const data = await response.json();
            
            if (data.status === 'healthy') {
                this.updateApiStatus('connected', 'Backend Connected');
            } else {
                throw new Error('Backend not healthy');
            }
        } catch (error) {
            console.error('Backend connection failed:', error);
            this.updateApiStatus('disconnected', 'Backend Unavailable');
            this.showErrorModal(
                'Backend Connection Failed',
                `Cannot connect to the backend server. Please ensure:
1. The backend is running on http://localhost:5000
2. There are no firewall restrictions
3. The port 5000 is available`
            );
        }
    }

    updateApiStatus(status, message) {
        const icon = {
            'checking': 'fa-sync fa-spin',
            'connected': 'fa-check-circle',
            'disconnected': 'fa-times-circle'
        }[status];
        
        const color = {
            'checking': 'var(--warning)',
            'connected': 'var(--success)',
            'disconnected': 'var(--danger)'
        }[status];
        
        if (elements.apiStatus) {
            elements.apiStatus.innerHTML = `
                <i class="fas ${icon}" style="color: ${color}"></i>
                <span>${message}</span>
            `;
        }
    }

    async uploadPDF(file) {
        this.showLoading('Uploading PDF', 'Processing your document...');
        
        const formData = new FormData();
        formData.append('file', file);

        try {
            // Use fetch directly for file upload
            const response = await fetch(`${API_CONFIG.baseURL}/api/upload`, {
                method: 'POST',
                body: formData,
            });

            if (!response.ok) {
                throw new Error(`Upload failed: ${response.status} ${response.statusText}`);
            }

            const data = await response.json();

            if (!data.success) {
                throw new Error(data.error || 'Upload failed');
            }

            state.sessionId = data.session_id;
            state.pdfText = data.text;
            state.currentFile = file;

            this.updateFileInfo(file, data.metadata || {});
            this.updateExtractedText(data.text);
            this.enableProcessingButtons();

            this.hideLoading();
            this.showSuccess('PDF uploaded and processed successfully');
            
        } catch (error) {
            this.hideLoading();
            console.error('Upload error:', error);
            
            let errorMessage = error.message;
            if (error.name === 'TypeError' && error.message.includes('fetch')) {
                errorMessage = 'Cannot connect to backend server. Please ensure the backend is running.';
            }
            
            this.showError(`Upload failed: ${errorMessage}`);
            this.removeCurrentFile();
        }
    }

    async extractText() {
        if (!state.pdfText) {
            this.showError('No text available to extract');
            return;
        }
        
        this.updateExtractedText(state.pdfText);
        this.showSuccess('Text extracted successfully');
    }

    async summarizeText() {
        if (!state.pdfText && !state.sessionId) {
            this.showError('No text available for summarization');
            return;
        }
        
        this.showLoading('AI Summarization', 'Generating smart summary...');
        
        if (elements.summaryText) {
            elements.summaryText.innerHTML = '<div class="spinner"></div>';
        }

        try {
            const response = await enhancedFetch('/api/summarize', {
                method: 'POST',
                body: JSON.stringify({
                    session_id: state.sessionId,
                    text: state.pdfText
                })
            });

            const data = await response.json();
            
            if (!data.success) {
                throw new Error(data.error || 'Summarization failed');
            }

            state.summary = data.summary;
            
            if (elements.summaryText) {
                const formattedSummary = data.summary.replace(/\n/g, '<br>');
                elements.summaryText.innerHTML = `<p>${formattedSummary}</p>`;
            }
            
            this.hideLoading();
            this.showSuccess('Summary generated successfully');
            
        } catch (error) {
            this.hideLoading();
            console.error('Summarization error:', error);
            this.showError(`Summarization failed: ${error.message}`);
            
            if (elements.summaryText) {
                elements.summaryText.innerHTML = `<p class="error">Error: ${error.message}</p>`;
            }
        }
    }

    async convertToAudio(type = 'text') {
        const text = type === 'summary' ? state.summary : state.pdfText;
        
        if ((!text || text.trim().length === 0) && !state.sessionId) {
            this.showError('No text available for audio conversion');
            return;
        }
        
        this.showLoading('Audio Generation', 'Converting text to speech...');
        
        if (elements.audioStatus) {
            elements.audioStatus.textContent = 'Generating audio...';
        }

        try {
            const response = await enhancedFetch('/api/tts', {
                method: 'POST',
                body: JSON.stringify({
                    session_id: state.sessionId,
                    text: text,
                    type: type
                })
            });

            if (!response.ok) {
                throw new Error(`Audio generation failed: ${response.status}`);
            }

            // Handle audio file response
            const blob = await response.blob();
            const audioUrl = URL.createObjectURL(blob);
            
            // Create audio element
            const audio = new Audio(audioUrl);
            state.audio = audio;
            
            // Setup audio player
            this.setupAudioPlayer(audio, type);
            
            this.hideLoading();
            this.showSuccess('Audio conversion completed');
            
        } catch (error) {
            this.hideLoading();
            console.error('TTS error:', error);
            this.showError(`Audio conversion failed: ${error.message}`);
        }
    }

    setupAudioPlayer(audio, type) {
        if (!elements.audioPlaceholder || !elements.audioPlayer) return;
        
        elements.audioPlaceholder.style.display = 'none';
        elements.audioPlayer.style.display = 'block';
        
        const title = type === 'summary' ? 'Summary Audio' : 'PDF Audio';
        if (elements.audioTitle) {
            elements.audioTitle.textContent = title;
        }
        
        if (elements.audioStatus) {
            elements.audioStatus.textContent = 'Ready to play';
        }
        
        // Setup audio event listeners
        audio.addEventListener('loadedmetadata', () => {
            if (elements.totalTime) {
                elements.totalTime.textContent = this.formatTime(audio.duration);
            }
        });
        
        audio.addEventListener('timeupdate', () => {
            if (elements.currentTime) {
                elements.currentTime.textContent = this.formatTime(audio.currentTime);
            }
            if (elements.progressBar) {
                const progress = (audio.currentTime / audio.duration) * 100;
                elements.progressBar.style.width = `${progress}%`;
            }
        });
        
        audio.addEventListener('ended', () => {
            state.isPlaying = false;
            this.updateAudioControls();
            if (elements.audioStatus) {
                elements.audioStatus.textContent = 'Playback completed';
            }
        });
        
        // Setup control buttons
        if (elements.playBtn) {
            elements.playBtn.onclick = () => {
                audio.play();
                state.isPlaying = true;
                this.updateAudioControls();
                if (elements.audioStatus) {
                    elements.audioStatus.textContent = 'Playing';
                }
            };
        }
        
        if (elements.pauseBtn) {
            elements.pauseBtn.onclick = () => {
                audio.pause();
                state.isPlaying = false;
                this.updateAudioControls();
                if (elements.audioStatus) {
                    elements.audioStatus.textContent = 'Paused';
                }
            };
        }
        
        if (elements.stopBtn) {
            elements.stopBtn.onclick = () => {
                audio.pause();
                audio.currentTime = 0;
                state.isPlaying = false;
                this.updateAudioControls();
                if (elements.audioStatus) {
                    elements.audioStatus.textContent = 'Stopped';
                }
            };
        }
        
        if (elements.volumeSlider) {
            elements.volumeSlider.oninput = (e) => {
                audio.volume = e.target.value / 100;
            };
        }
        
        if (elements.muteBtn) {
            elements.muteBtn.onclick = () => {
                audio.muted = !audio.muted;
                elements.muteBtn.innerHTML = audio.muted ? 
                    '<i class="fas fa-volume-mute"></i>' : 
                    '<i class="fas fa-volume-up"></i>';
            };
        }
        
        this.updateAudioControls();
    }

    updateAudioControls() {
        if (!elements.playBtn || !elements.pauseBtn) return;
        
        if (state.isPlaying) {
            elements.playBtn.style.display = 'none';
            elements.pauseBtn.style.display = 'block';
        } else {
            elements.playBtn.style.display = 'block';
            elements.pauseBtn.style.display = 'none';
        }
    }

    formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    showErrorModal(title, message) {
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.style.display = 'flex';
        modal.innerHTML = `
            <div class="modal-content" style="max-width: 500px;">
                <div style="text-align: center; color: var(--danger); margin-bottom: 20px;">
                    <i class="fas fa-exclamation-triangle" style="font-size: 3rem;"></i>
                </div>
                <h3>${title}</h3>
                <p style="margin: 20px 0; line-height: 1.5; white-space: pre-line;">${message}</p>
                <div style="display: flex; gap: 10px; justify-content: center;">
                    <button class="btn-primary" onclick="this.closest('.modal').remove()">
                        <i class="fas fa-times"></i>
                        Close
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    showSuccess(message) {
        // Simple success notification
        console.log('Success:', message);
        // You can add toast notifications here
    }

    loadThemePreference() {
        const isDarkMode = localStorage.getItem('darkMode') === 'true';
        if (isDarkMode) {
            document.body.classList.add('dark-mode');
            if (elements.themeToggle) {
                elements.themeToggle.innerHTML = '<i class="fas fa-sun"></i>';
            }
        }
    }

    setupEventListeners() {
        // Theme Toggle
        if (elements.themeToggle) {
            elements.themeToggle.addEventListener('click', () => {
                document.body.classList.toggle('dark-mode');
                const isDarkMode = document.body.classList.contains('dark-mode');
                localStorage.setItem('darkMode', isDarkMode);
                elements.themeToggle.innerHTML = isDarkMode ? 
                    '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
            });
        }

        // File Upload
        if (elements.uploadArea) {
            elements.uploadArea.addEventListener('click', () => elements.fileInput?.click());
            elements.uploadArea.addEventListener('dragover', this.handleDragOver.bind(this));
            elements.uploadArea.addEventListener('dragleave', this.handleDragLeave.bind(this));
            elements.uploadArea.addEventListener('drop', this.handleFileDrop.bind(this));
        }

        if (elements.fileInput) {
            elements.fileInput.addEventListener('change', this.handleFileSelect.bind(this));
        }

        if (elements.removeFile) {
            elements.removeFile.addEventListener('click', this.removeCurrentFile.bind(this));
        }

        // Processing Buttons
        if (elements.extractBtn) {
            elements.extractBtn.addEventListener('click', () => this.extractText());
        }

        if (elements.summarizeBtn) {
            elements.summarizeBtn.addEventListener('click', () => this.summarizeText());
        }

        if (elements.audioBtn) {
            elements.audioBtn.addEventListener('click', () => this.convertToAudio('text'));
        }

        if (elements.clearBtn) {
            elements.clearBtn.addEventListener('click', () => this.clearAll());
        }

        if (elements.copySummary) {
            elements.copySummary.addEventListener('click', () => this.copySummaryToClipboard());
        }

        // Prevent default drag and drop behaviors
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
            document.addEventListener(eventName, this.preventDefaults, false);
        });
    }

    preventDefaults(e) {
        e.preventDefault();
        e.stopPropagation();
    }

    handleDragOver(e) {
        e.preventDefault();
        if (elements.uploadArea) {
            elements.uploadArea.style.borderColor = 'var(--primary)';
            elements.uploadArea.style.background = 'var(--gray-200)';
        }
    }

    handleDragLeave() {
        if (elements.uploadArea) {
            elements.uploadArea.style.borderColor = 'var(--primary-light)';
            elements.uploadArea.style.background = 'var(--gray-100)';
        }
    }

    handleFileDrop(e) {
        e.preventDefault();
        this.handleDragLeave();
        
        if (e.dataTransfer.files.length) {
            if (elements.fileInput) {
                elements.fileInput.files = e.dataTransfer.files;
            }
            this.handleFileSelect(e);
        }
    }

    handleFileSelect(e) {
        const file = e.target.files?.[0] || e.dataTransfer?.files?.[0];
        
        if (file && file.type === 'application/pdf') {
            this.uploadPDF(file);
        } else {
            this.showError('Please select a valid PDF file.');
        }
    }

    updateFileInfo(file, metadata) {
        if (elements.fileName && elements.fileMeta && elements.fileInfo) {
            elements.fileName.textContent = file.name;
            const fileSize = (file.size / (1024 * 1024)).toFixed(2);
            const pages = metadata.pages || 'Unknown';
            elements.fileMeta.textContent = `${pages} pages • ${fileSize} MB`;
            elements.fileInfo.style.display = 'flex';
            
            if (elements.uploadArea) {
                elements.uploadArea.style.display = 'none';
            }
        }
    }

    removeCurrentFile() {
        if (elements.fileInput) elements.fileInput.value = '';
        if (elements.fileInfo) elements.fileInfo.style.display = 'none';
        if (elements.uploadArea) elements.uploadArea.style.display = 'flex';
        this.disableProcessingButtons();
        state.currentFile = null;
        state.sessionId = null;
    }

    updateExtractedText(text) {
        if (elements.extractedText) {
            const formattedText = text.replace(/\n/g, '<br>');
            elements.extractedText.innerHTML = `<p>${formattedText}</p>`;
            this.updateTextStats(text);
        }
    }

    updateTextStats(text) {
        if (elements.wordCount && elements.readTime) {
            const words = text.trim() ? text.trim().split(/\s+/).length : 0;
            const minutes = Math.ceil(words / 200);
            
            elements.wordCount.textContent = words.toLocaleString();
            elements.readTime.textContent = minutes;
        }
    }

    enableProcessingButtons() {
        const buttons = ['extractBtn', 'summarizeBtn', 'audioBtn', 'clearBtn'];
        buttons.forEach(btn => {
            if (elements[btn]) {
                elements[btn].disabled = false;
            }
        });
    }

    disableProcessingButtons() {
        const buttons = ['extractBtn', 'summarizeBtn', 'audioBtn', 'clearBtn'];
        buttons.forEach(btn => {
            if (elements[btn]) {
                elements[btn].disabled = true;
            }
        });
    }

    copySummaryToClipboard() {
        if (!state.summary) {
            this.showError('No summary to copy');
            return;
        }
        
        navigator.clipboard.writeText(state.summary).then(() => {
            if (elements.copySummary) {
                const originalHTML = elements.copySummary.innerHTML;
                elements.copySummary.innerHTML = '<i class="fas fa-check"></i>';
                elements.copySummary.title = 'Copied!';
                setTimeout(() => {
                    elements.copySummary.innerHTML = originalHTML;
                    elements.copySummary.title = 'Copy Summary';
                }, 2000);
            }
            this.showSuccess('Summary copied to clipboard');
        }).catch(err => {
            this.showError('Failed to copy summary to clipboard');
        });
    }

    clearAll() {
        if (state.sessionId) {
            fetch(`${API_CONFIG.baseURL}/api/cleanup`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ session_id: state.sessionId })
            }).catch(console.error);
        }

        // Reset state
        state = {
            sessionId: null,
            pdfText: '',
            summary: '',
            audio: null,
            isPlaying: false,
            currentFile: null
        };

        // Reset UI
        this.removeCurrentFile();
        
        if (elements.extractedText) {
            elements.extractedText.innerHTML = `
                <div class="placeholder">
                    <i class="fas fa-file-alt"></i>
                    <p>Extracted text will appear here</p>
                </div>
            `;
        }
        
        if (elements.summaryText) {
            elements.summaryText.innerHTML = `
                <div class="placeholder">
                    <i class="fas fa-sparkles"></i>
                    <p>AI-generated summary will appear here</p>
                </div>
            `;
        }
        
        if (elements.audioPlaceholder && elements.audioPlayer) {
            elements.audioPlaceholder.style.display = 'flex';
            elements.audioPlayer.style.display = 'none';
        }
        
        this.updateTextStats('');
        
        if (state.audio) {
            state.audio.pause();
            state.audio = null;
        }
        
        this.showSuccess('All cleared');
    }

    showLoading(title, message) {
        if (elements.loadingTitle) elements.loadingTitle.textContent = title;
        if (elements.loadingMessage) elements.loadingMessage.textContent = message;
        if (elements.loadingModal) elements.loadingModal.style.display = 'flex';
    }

    hideLoading() {
        if (elements.loadingModal) elements.loadingModal.style.display = 'none';
    }

    showError(message) {
        console.error('Error:', message);
        alert(`Error: ${message}`);
    }
}

// Initialize the application when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new SmartPDFReader();
});