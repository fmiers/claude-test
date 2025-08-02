const vscode = require('vscode');
const Anthropic = require('@anthropic-ai/sdk');
const { initializeApp } = require('firebase/app');
const { getDatabase, ref, onValue, push, set, onDisconnect, remove } = require('firebase/database');
const fs = require('fs');
const path = require('path');

let firebaseApp;
let database;
let messagesRef;
let responseRef;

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
        // Your web app's Firebase configuration
        const firebaseConfig = {
            apiKey: "AIzaSyAiV3MXxSK1s13wrQCY_QJQoEV86aJD5M0",
            authDomain: "skipperrelay.firebaseapp.com",
            databaseURL: "https://skipperrelay-default-rtdb.europe-west1.firebasedatabase.app",
            projectId: "skipperrelay",
            storageBucket: "skipperrelay.firebasestorage.app",
            messagingSenderId: "441859595257",
            appId: "1:441859595257:web:c2388c0da5df5f877e7b28"
        };

        // Initialize Firebase
        firebaseApp = initializeApp(firebaseConfig);
        database = getDatabase(firebaseApp);
        
        // Set up references for communication
        messagesRef = ref(database, 'messages');
        responseRef = ref(database, 'responses');
        
        // Listen for incoming messages
        onValue(messagesRef, (snapshot) => {
            const data = snapshot.val();
            console.log('Firebase message received:', data);
            if (data) {
                handleFirebaseMessage(data);
            } else {
                console.log('No data in Firebase message');
            }
        });
        
        // Set up presence/connection status
        const connectedRef = ref(database, 'clients/vscode-extension');
        set(connectedRef, {
            connected: true,
            timestamp: new Date().toISOString(),
            status: 'online'
        });
        
        // Handle disconnect
        onDisconnect(connectedRef).set({
            connected: false,
            timestamp: new Date().toISOString(),
            status: 'offline'
        });
        
        console.log('Firebase initialized and connected');
        vscode.window.showInformationMessage('Connected to Firebase relay');
        
    } catch (error) {
        console.error('Firebase initialization error:', error);
        vscode.window.showErrorMessage(`Firebase connection failed: ${error.message}`);
    }
}

async function handleFirebaseMessage(messageData) {
    try {
        console.log('Processing message data:', messageData);
        const latestMessageKey = Object.keys(messageData).pop();
        const latestMessage = messageData[latestMessageKey];
        
        console.log('Latest message:', latestMessage);
        
        // Send acknowledgment immediately
        const ackData = {
            messageId: latestMessageKey,
            status: 'received',
            timestamp: new Date().toISOString(),
            receivedBy: 'vscode-extension'
        };
        
        await push(responseRef, ackData);
        console.log('Acknowledgment sent for message:', latestMessageKey);
        
        // Delete the processed message
        const messageToDeleteRef = ref(database, `messages/${latestMessageKey}`);
        await remove(messageToDeleteRef);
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
            await push(responseRef, responseData);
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
            
            await push(responseRef, errorResponseData);
            console.log('Error response sent to Firebase');
        }
    } catch (error) {
        console.error('Error handling Firebase message:', error);
        
        // Send error response
        const errorData = {
            messageId: latestMessageKey || 'unknown',
            error: error.message,
            timestamp: new Date().toISOString(),
            status: 'error'
        };
        
        await push(responseRef, errorData);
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
    const regex = /```(\w+)?\n([\s\S]*?)```/g;
    let match;
    
    while ((match = regex.exec(text)) !== null) {
        const language = match[1] || 'txt';
        const code = match[2];
        codeBlocks.push({ language, code });
    }
    
    return codeBlocks;
}

async function saveCodeBlocks(codeBlocks) {
    const savedFiles = [];
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    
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
    if (database) {
        // Clean up Firebase connection
        const connectedRef = ref(database, 'clients/vscode-extension');
        set(connectedRef, {
            connected: false,
            timestamp: new Date().toISOString(),
            status: 'offline'
        });
        console.log('Firebase connection closed');
    }
}

module.exports = {
    activate,
    deactivate
};