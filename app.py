from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import PyPDF2
import io
import os
import tempfile
import uuid
from datetime import datetime
import re
from gtts import gTTS
import nltk
from nltk.tokenize import sent_tokenize, word_tokenize
from nltk.corpus import stopwords
from collections import defaultdict

# Download required NLTK data
try:
    nltk.data.find('tokenizers/punkt')
except LookupError:
    print("Downloading NLTK punkt data...")
    nltk.download('punkt', quiet=True)

try:
    nltk.data.find('corpora/stopwords')
except LookupError:
    print("Downloading NLTK stopwords data...")
    nltk.download('stopwords', quiet=True)

app = Flask(__name__)
CORS(app)  # Enable CORS for all routes

# Configuration
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB max file size
app.config['UPLOAD_FOLDER'] = tempfile.gettempdir()

def extract_text_from_pdf(file):
    """Extract text from PDF file"""
    pdf_reader = PyPDF2.PdfReader(file)
    text = ""
    num_pages = len(pdf_reader.pages)
    
    # Extract text from each page
    for page in pdf_reader.pages:
        text += page.extract_text() + "\n\n"
    
    return text, num_pages

def simple_text_summarizer(text, num_sentences=5):
    """
    A simple text summarization algorithm that doesn't rely on external APIs
    Based on frequency of words and sentence scoring
    """
    # Tokenize the text into sentences
    try:
        sentences = sent_tokenize(text)
    except:
        # Fallback if tokenization fails
        sentences = [s.strip() for s in text.split('.') if s.strip()]
    
    if len(sentences) <= num_sentences:
        return text  # Return original text if it's already short
    
    # Clean and tokenize words
    words = word_tokenize(text.lower())
    
    # Remove stopwords and punctuation
    stop_words = set(stopwords.words('english'))
    words = [word for word in words if word.isalnum() and word not in stop_words]
    
    # Calculate word frequencies
    word_freq = defaultdict(int)
    for word in words:
        word_freq[word] += 1
    
    # Score sentences based on word frequencies
    sentence_scores = defaultdict(int)
    for i, sentence in enumerate(sentences):
        for word in word_tokenize(sentence.lower()):
            if word in word_freq:
                sentence_scores[i] += word_freq[word]
    
    # Get top N sentences
    top_sentences = sorted(sentence_scores, key=sentence_scores.get, reverse=True)[:num_sentences]
    top_sentences.sort()  # Maintain original order
    
    # Generate summary
    summary = ' '.join(sentences[i] for i in top_sentences)
    return summary

@app.route('/')
def index():
    return jsonify({"message": "Smart PDF Reader API", "status": "running"})

@app.route('/api/health')
def health_check():
    """Health check endpoint for frontend"""
    return jsonify({"status": "healthy", "message": "Backend is running"})

@app.route('/api/upload', methods=['POST'])
def upload_pdf():
    """
    Handle PDF upload and text extraction
    """
    if 'file' not in request.files:
        return jsonify({"error": "No file provided", "success": False}), 400
    
    file = request.files['file']
    if file.filename == '':
        return jsonify({"error": "No file selected", "success": False}), 400
    
    if file and file.filename.lower().endswith('.pdf'):
        try:
            # Extract text from PDF
            text, num_pages = extract_text_from_pdf(file)
            
            # Generate a unique ID for this session
            session_id = str(uuid.uuid4())
            
            # Store the extracted text in a temporary file
            text_file = os.path.join(app.config['UPLOAD_FOLDER'], f"{session_id}.txt")
            with open(text_file, 'w', encoding='utf-8') as f:
                f.write(text)
            
            return jsonify({
                "session_id": session_id,
                "text": text,
                "num_pages": num_pages,
                "metadata": {
                    "pages": num_pages,
                    "size": len(text)
                },
                "message": "PDF processed successfully",
                "success": True
            })
            
        except Exception as e:
            return jsonify({"error": f"Error processing PDF: {str(e)}", "success": False}), 500
    
    return jsonify({"error": "Invalid file type. Please upload a PDF", "success": False}), 400

@app.route('/api/summarize', methods=['POST'])
def summarize_text():
    """
    Generate summary of the extracted text
    """
    data = request.json
    session_id = data.get('session_id')
    text = data.get('text')
    
    if not session_id and not text:
        return jsonify({"error": "Either session_id or text must be provided", "success": False}), 400
    
    # If session_id is provided, retrieve the text from stored file
    if session_id:
        text_file = os.path.join(app.config['UPLOAD_FOLDER'], f"{session_id}.txt")
        if not os.path.exists(text_file):
            return jsonify({"error": "Session not found", "success": False}), 404
        
        with open(text_file, 'r', encoding='utf-8') as f:
            text = f.read()
    
    # Limit text length for summarization
    if len(text) > 100000:
        text = text[:100000]
    
    try:
        # Use our simple summarizer
        summary = simple_text_summarizer(text)
        
        # Store the summary in a temporary file
        if session_id:
            summary_file = os.path.join(app.config['UPLOAD_FOLDER'], f"{session_id}_summary.txt")
            with open(summary_file, 'w', encoding='utf-8') as f:
                f.write(summary)
        
        return jsonify({
            "session_id": session_id,
            "summary": summary,
            "message": "Summary generated successfully",
            "success": True
        })
        
    except Exception as e:
        return jsonify({"error": f"Error generating summary: {str(e)}", "success": False}), 500

@app.route('/api/tts', methods=['POST'])
def text_to_speech():
    """
    Convert text to speech and return audio file
    """
    data = request.json
    session_id = data.get('session_id')
    text = data.get('text')
    text_type = data.get('type', 'text')  # 'text' or 'summary'
    
    if not session_id and not text:
        return jsonify({"error": "Either session_id or text must be provided", "success": False}), 400
    
    # If session_id is provided, retrieve the text from stored file
    if session_id:
        if text_type == 'summary':
            text_file = os.path.join(app.config['UPLOAD_FOLDER'], f"{session_id}_summary.txt")
        else:
            text_file = os.path.join(app.config['UPLOAD_FOLDER'], f"{session_id}.txt")
            
        if not os.path.exists(text_file):
            return jsonify({"error": "Session not found", "success": False}), 404
        
        with open(text_file, 'r', encoding='utf-8') as f:
            text = f.read()
    
    # Limit text length for TTS
    if len(text) > 5000:
        text = text[:5000] + "... [text truncated for audio conversion]"
    
    try:
        # Generate speech using gTTS
        tts = gTTS(text=text, lang='en', slow=False)
        
        # Save to temporary file
        audio_filename = f"{session_id or uuid.uuid4()}_audio.mp3"
        audio_path = os.path.join(app.config['UPLOAD_FOLDER'], audio_filename)
        tts.save(audio_path)
        
        return send_file(
            audio_path,
            as_attachment=True,
            download_name="audio_output.mp3",
            mimetype="audio/mpeg"
        )
        
    except Exception as e:
        return jsonify({"error": f"Error generating audio: {str(e)}", "success": False}), 500

@app.route('/api/cleanup', methods=['POST'])
def cleanup():
    """
    Clean up temporary files for a session
    """
    data = request.json
    session_id = data.get('session_id')
    
    if not session_id:
        return jsonify({"error": "session_id is required", "success": False}), 400
    
    # Remove all temporary files for this session
    files_to_remove = [
        os.path.join(app.config['UPLOAD_FOLDER'], f"{session_id}.txt"),
        os.path.join(app.config['UPLOAD_FOLDER'], f"{session_id}_summary.txt"),
        os.path.join(app.config['UPLOAD_FOLDER'], f"{session_id}_audio.mp3"),
    ]
    
    removed_files = []
    for file_path in files_to_remove:
        if os.path.exists(file_path):
            try:
                os.remove(file_path)
                removed_files.append(os.path.basename(file_path))
            except:
                pass  # Ignore errors if file doesn't exist
    
    return jsonify({
        "message": "Cleanup completed", 
        "session_id": session_id,
        "removed_files": removed_files,
        "success": True
    })

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)