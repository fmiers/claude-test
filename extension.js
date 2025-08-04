const vscode = require('vscode');
const Anthropic = require('@anthropic-ai/sdk');
const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');

let database;
let messagesRef;
let responseRef;
let isAuthenticated = false;

function activate(context) {
    console.log('VSCodeExtensionClaudeJira is now active!');
    
    // Initialize Firebase connection
    initializeFirebase();

    let helloWorldDisposable = vscode.commands.registerCommand('claude-jira.helloWorld', function () {
        vscode.window.showInformationMessage('Hello World from VSCodeExtensionClaudeJira!');
    });

    let sendToClaudeDisposable = vscode.commands.registerCommand('claude-jira.sendToClaude', async function () {
        const config = vscode.workspace.getConfiguration('claudeExtension');
        const apiKey = config.get('apiKey');
        
        if (!apiKey) {
            vscode.window.showErrorMessage('Please set your Claude API key in settings');
            return;
        }

        const prompt = await vscode.window.showInputBox({
            prompt: 'Enter your prompt for Claude',
            placeHolder: 'What would you like to ask Claude?'
        });

        if (!prompt) return;

        try {
            const anthropic = new Anthropic({
                apiKey: apiKey
            });

            vscode.window.showInformationMessage('Sending to Claude...');

            const response = await anthropic.messages.create({
                model: 'claude-3-5-sonnet-20241022',
                max_tokens: 1000,
                messages: [
                    { role: 'user', content: prompt }
                ]
            });

            const responseText = response.content[0].text;
            
            const document = await vscode.workspace.openTextDocument({
                content: `Prompt: ${prompt}\n\nClaude's Response:\n${responseText}`,
                language: 'markdown'
            });
            
            await vscode.window.showTextDocument(document);

        } catch (error) {
            vscode.window.showErrorMessage(`Error: ${error.message}`);
        }
    });

    context.subscriptions.push(helloWorldDisposable, sendToClaudeDisposable);
}

function initializeFirebase() {
    try {
        // Initialize Firebase Admin SDK with service account
        const serviceAccount = require('./firebase-key.json');
        
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
            databaseURL: 'https://skipperrelay-default-rtdb.europe-west1.firebasedatabase.app'
        });
        
        database = admin.database();
        isAuthenticated = true;
        
        console.log('Firebase Admin SDK initialized successfully');
        vscode.window.showInformationMessage('Connected to Firebase with service account');
        
        setupFirebaseListeners();
        
    } catch (error) {
        console.error('Firebase initialization error:', error);
        vscode.window.showErrorMessage(`Firebase connection failed: ${error.message}`);
        isAuthenticated = false;
    }
}

function setupFirebaseListeners() {
    if (!isAuthenticated) {
        console.log('Not authenticated, skipping Firebase listeners setup');
        return;
    }

    try {
        // Set up references for communication
        messagesRef = database.ref('messages');
        responseRef = database.ref('responses');
        
        // Listen for incoming messages
        messagesRef.on('value', (snapshot) => {
            const data = snapshot.val();
            console.log('Firebase message received:', data);
            if (data) {
                handleFirebaseMessage(data);
            } else {
                console.log('No data in Firebase message');
            }
        });
        
        // Set up presence/connection status
        const connectedRef = database.ref('clients/vscode-extension');
        connectedRef.set({
            connected: true,
            timestamp: new Date().toISOString(),
            status: 'online',
            authenticated: true
        });
        
        // Handle disconnect
        connectedRef.onDisconnect().set({
            connected: false,
            timestamp: new Date().toISOString(),
            status: 'offline',
            authenticated: false
        });
        
        console.log('Firebase listeners initialized and connected');
        vscode.window.showInformationMessage('Connected to Firebase relay');
        
    } catch (error) {
        console.error('Firebase listeners setup error:', error);
        vscode.window.showErrorMessage(`Firebase listeners setup failed: ${error.message}`);
    }
}

async function handleFirebaseMessage(messageData) {
    if (!isAuthenticated) {
        console.log('Not authenticated, cannot handle Firebase message');
        return;
    }

    let latestMessageKey = 'unknown';
    try {
        console.log('Processing message data:', messageData);
        latestMessageKey = Object.keys(messageData).pop();
        const latestMessage = messageData[latestMessageKey];
        
        console.log('Latest message:', latestMessage);
        
        // Send acknowledgment immediately
        const ackData = {
            messageId: latestMessageKey,
            status: 'received',
            timestamp: new Date().toISOString(),
            receivedBy: 'vscode-extension'
        };
        
        await responseRef.push(ackData);
        console.log('Acknowledgment sent for message:', latestMessageKey);
        
        // Delete the processed message
        const messageToDeleteRef = database.ref(`messages/${latestMessageKey}`);
        await messageToDeleteRef.remove();
        console.log('Message deleted:', latestMessageKey);
        
        // Process any message
        console.log('Processing message:', latestMessage);
        
        // Create message preview from prompt, message, or entire object
        const messageText = latestMessage.prompt || latestMessage.message || JSON.stringify(latestMessage);
        const messagePreview = messageText.length > 50 
            ? messageText.substring(0, 50) + "..."
            : messageText;
        
        try {
            // Send message to Claude API
            const claudeResponse = await handleClaudeRequest(messageText);
            console.log('Claude response received:', claudeResponse);
            
            // Check if response contains code blocks
            const codeBlocks = extractCodeBlocks(claudeResponse);
            console.log('Code blocks found:', codeBlocks.length);
            console.log('Code blocks:', codeBlocks);
            let finalResponse = claudeResponse;
            
            if (codeBlocks.length > 0) {
                console.log('Code blocks detected, saving to files...');
                const savedFiles = await saveCodeBlocks(codeBlocks);
                console.log('Files saved:', savedFiles);
                
                // Modify response to indicate files were saved
                finalResponse = `Code has been saved to the following files:\n${savedFiles.join('\n')}\n\nOriginal response:\n${claudeResponse}`;
            } else {
                console.log('No code blocks detected in response');
            }
            
            // Send Claude's response back to Firebase
            const responseData = {
                messageId: latestMessageKey,
                response: finalResponse,
                message: `Answer to: ${messagePreview}`,
                timestamp: new Date().toISOString(),
                status: 'completed'
            };
            
            console.log('Sending response data:', responseData);
            await responseRef.push(responseData);
            console.log('Response sent to Firebase');
        } catch (claudeError) {
            console.error('Claude API error:', claudeError);
            
            // Send error response
            const errorResponseData = {
                messageId: latestMessageKey,
                response: `Error: ${claudeError.message}`,
                message: `Answer to: ${messagePreview}`,
                timestamp: new Date().toISOString(),
                status: 'error'
            };
            
            await responseRef.push(errorResponseData);
            console.log('Error response sent to Firebase');
        }
    } catch (error) {
        console.error('Error handling Firebase message:', error);
        
        // Send error response
        const errorData = {
            messageId: latestMessageKey,
            error: error.message,
            timestamp: new Date().toISOString(),
            status: 'error'
        };
        
        await responseRef.push(errorData);
    }
}

async function handleClaudeRequest(prompt) {
    const config = vscode.workspace.getConfiguration('claudeExtension');
    const apiKey = config.get('apiKey');
    
    if (!apiKey) {
        throw new Error('Claude API key not configured');
    }
    
    const anthropic = new Anthropic({ apiKey: apiKey });
    
    const response = await anthropic.messages.create({
        model: 'claude-3-5-sonnet-20241022',
        max_tokens: 1000,
        messages: [{ role: 'user', content: prompt }]
    });
    
    return response.content[0].text;
}

function extractCodeBlocks(text) {
    const codeBlocks = [];
    // More flexible regex to handle various code block formats
    const regex = /```(\w+)?\s*\r?\n([\s\S]*?)(?:\r?\n```|$)/g;
    let match;
    
    console.log('Searching for code blocks in text:', text.substring(0, 200) + '...');
    
    while ((match = regex.exec(text)) !== null) {
        const language = match[1] || 'txt';
        const code = match[2].trim();
        console.log(`Found code block - Language: ${language}, Code length: ${code.length}`);
        codeBlocks.push({ language, code });
    }
    
    console.log(`Total code blocks found: ${codeBlocks.length}`);
    return codeBlocks;
}

async function saveCodeBlocks(codeBlocks) {
    const savedFiles = [];
    const workspaceFolder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
    
    if (!workspaceFolder) {
        console.log('No workspace folder found');
        return ['No workspace folder available'];
    }
    
    const baseDir = workspaceFolder.uri.fsPath;
    
    for (let i = 0; i < codeBlocks.length; i++) {
        const block = codeBlocks[i];
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const extension = getFileExtension(block.language);
        const filename = `claude-generated-${timestamp}-${i + 1}.${extension}`;
        const filePath = path.join(baseDir, filename);
        
        try {
            fs.writeFileSync(filePath, block.code);
            savedFiles.push(filename);
            console.log('Saved code to:', filename);
            
            // Open the file in VSCode
            const document = await vscode.workspace.openTextDocument(filePath);
            await vscode.window.showTextDocument(document);
            
        } catch (error) {
            console.error('Error saving file:', error);
            savedFiles.push(`Error saving ${filename}: ${error.message}`);
        }
    }
    
    return savedFiles;
}

function getFileExtension(language) {
    const extensions = {
        'javascript': 'js',
        'typescript': 'ts',
        'python': 'py',
        'java': 'java',
        'cpp': 'cpp',
        'c': 'c',
        'html': 'html',
        'css': 'css',
        'json': 'json',
        'xml': 'xml',
        'sql': 'sql',
        'bash': 'sh',
        'shell': 'sh',
        'yaml': 'yml',
        'markdown': 'md'
    };
    
    return extensions[language.toLowerCase()] || 'txt';
}

function deactivate() {
    if (database && isAuthenticated) {
        // Clean up Firebase connection
        const connectedRef = database.ref('clients/vscode-extension');
        connectedRef.set({
            connected: false,
            timestamp: new Date().toISOString(),
            status: 'offline',
            authenticated: false
        });
        console.log('Firebase connection closed');
    }
}

module.exports = {
    activate,
    deactivate
};