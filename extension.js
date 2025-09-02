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
    // ========================================
    // ACTIVATION FUNCTION - Entry point for extension
    // Testing CCfVSC edit functionality - 2025-08-13
    // ========================================
    console.log('JAI VSCode Extension is now active!');
    console.log('Testing Claude Code for VS Code diff capability');
    
    // Initialize Firebase connection for Jira relay communication
    // Testing diff display after CCfVSC reinstall - timestamp: 2025-08-12 (diff test)
    initializeFirebase();

    let jaiXtensionDisposable = vscode.commands.registerCommand('jai-vscode.jaiXtension', function () {
        vscode.window.showInformationMessage('JAI_Xtension is active and ready!');
    });

    let sendToClaudeDisposable = vscode.commands.registerCommand('jai-vscode.sendToClaude', async function () {
        console.log('🔑 SEND TO CLAUDE - API KEY DEBUG');
        const config = vscode.workspace.getConfiguration('jaiExtension');
        console.log('Config object:', config);
        console.log('Config has apiKey:', config.has('apiKey'));
        const apiKey = config.get('apiKey');
        console.log('Retrieved API key:', apiKey ? `${apiKey.substring(0, 10)}...` : 'undefined/empty');
        console.log('API key length:', apiKey ? apiKey.length : 0);
        console.log('API key type:', typeof apiKey);
        
        if (!apiKey) {
            console.log('🔑 API KEY MISSING - showing error to user');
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

    context.subscriptions.push(jaiXtensionDisposable, sendToClaudeDisposable);
}

function initializeFirebase() {
    try {
        // Get the extension's directory path
        const extensionPath = path.dirname(__filename);
        const firebaseKeyPath = path.join(extensionPath, 'firebase-key.json');
        
        // Check if Firebase key file exists
        if (!fs.existsSync(firebaseKeyPath)) {
            console.log('Firebase key file not found - Firebase features will be disabled');
            console.log('Looking for firebase-key.json at:', firebaseKeyPath);
            vscode.window.showInformationMessage('JAI Extension: Firebase key not found. Direct Claude commands available, Firebase relay disabled.');
            isAuthenticated = false;
            return;
        }

        // Initialize Firebase Admin SDK with service account
        const serviceAccount = require(firebaseKeyPath);
        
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
        vscode.window.showInformationMessage(`Firebase connection failed: ${error.message}. Direct Claude commands still available.`);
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
            console.log('🔥 FIREBASE LISTENER TRIGGERED');
            console.log('Snapshot exists:', !!snapshot);
            console.log('Snapshot key:', snapshot.key);
            
            const data = snapshot.val();
            console.log('🔥 SNAPSHOT DATA:', data);
            console.log('Data type:', typeof data);
            console.log('Data is truthy:', !!data);
            console.log('Data keys (if object):', data ? Object.keys(data) : 'N/A');
            
            if (data) {
                console.log('🔥 CALLING handleFirebaseMessage');
                handleFirebaseMessage(data);
            } else {
                console.log('🔥 NO DATA - NOT CALLING handleFirebaseMessage');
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
    console.log('🚀 ENTERED handleFirebaseMessage');
    console.log('isAuthenticated:', isAuthenticated);
    
    if (!isAuthenticated) {
        console.log('❌ Not authenticated, cannot handle Firebase message');
        return;
    }

    let latestMessageKey = 'unknown';
    try {
        console.log('🚀 Processing message data:', messageData);
        console.log('🚀 Message data type:', typeof messageData);
        console.log('🚀 Message data keys:', Object.keys(messageData));
        
        // Extract userId and commandId from the nested structure
        // Messages arrive at /messages/{userId}/{commandId}
        let userId = null;
        let commandId = null;
        
        // Check if messageData has userId level
        const userIds = Object.keys(messageData);
        if (userIds.length > 0) {
            userId = userIds[userIds.length - 1]; // Get the latest userId
            const userMessages = messageData[userId];
            
            if (userMessages && typeof userMessages === 'object') {
                const commandIds = Object.keys(userMessages);
                if (commandIds.length > 0) {
                    commandId = commandIds[commandIds.length - 1]; // Get the latest commandId
                    latestMessageKey = commandId;
                    console.log('🚀 Extracted userId:', userId);
                    console.log('🚀 Extracted commandId:', commandId);
                }
            }
        }
        
        console.log('🚀 Latest message key:', latestMessageKey);
        
        // Get the actual message from the nested structure
        const latestMessage = userId && commandId ? messageData[userId][commandId] : messageData[latestMessageKey];
        console.log('🚀 Latest message:', latestMessage);
        console.log('🚀 Latest message type:', typeof latestMessage);
        
        // Send acknowledgment immediately
        console.log('🚀 SENDING ACKNOWLEDGMENT');
        const ackData = {
            messageId: latestMessageKey,
            status: 'received',
            timestamp: new Date().toISOString(),
            receivedBy: 'vscode-extension'
        };
        
        await responseRef.push(ackData);
        console.log('🚀 Acknowledgment sent for message:', latestMessageKey);
        
        // Delete the processed message
        console.log('🚀 DELETING MESSAGE');
        const messagePath = userId && commandId ? `messages/${userId}/${commandId}` : `messages/${latestMessageKey}`;
        const messageToDeleteRef = database.ref(messagePath);
        await messageToDeleteRef.remove();
        console.log('🚀 Message deleted from path:', messagePath);
        
        // Process message based on type
        console.log('🚀 STARTING MESSAGE PROCESSING');
        console.log('Processing message:', latestMessage);
        console.log('=== MESSAGE DEBUG INFO ===');
        console.log('Message structure:', JSON.stringify(latestMessage, null, 2));
        console.log('Message keys:', Object.keys(latestMessage));
        console.log('Message type field (direct):', latestMessage.type);
        console.log('Type field exists (hasOwnProperty):', latestMessage.hasOwnProperty('type'));
        console.log('Type comparison result:', latestMessage.type === 'epics-conversion');
        
        // Check if type is nested in common locations
        console.log('--- CHECKING NESTED LOCATIONS ---');
        if (latestMessage.prompt) {
            console.log('Prompt object:', typeof latestMessage.prompt, latestMessage.prompt);
            if (typeof latestMessage.prompt === 'object') {
                console.log('Prompt has type?', latestMessage.prompt.type);
            }
        }
        if (latestMessage.message) {
            console.log('Message object:', typeof latestMessage.message, latestMessage.message);
            if (typeof latestMessage.message === 'object') {
                console.log('Message has type?', latestMessage.message.type);
            }
        }
        
        // Look for 'type' anywhere in the object recursively
        function findTypeField(obj, path = '') {
            for (const [key, value] of Object.entries(obj)) {
                const currentPath = path ? `${path}.${key}` : key;
                if (key === 'type') {
                    console.log(`Found 'type' field at: ${currentPath} = ${value}`);
                }
                if (typeof value === 'object' && value !== null) {
                    findTypeField(value, currentPath);
                }
            }
        }
        
        console.log('--- SEARCHING FOR TYPE FIELD ---');
        findTypeField(latestMessage);
        console.log('===============================');
        
        // Check message type for different processing flows
        // First check: Direct type field (for epics-conversion messages)
        if (latestMessage.type === 'epics-conversion') {
            console.log('✅ ROUTING TO: epics-conversion handler (direct type)');
            await handleEpicsConversion(latestMessage, latestMessageKey, userId, commandId);
            return;
        }
        
        // Second check: Nested type field (for code-generation messages)
        const actualMessage = latestMessage[Object.keys(latestMessage)[0]];
        console.log('Extracted actual message:', actualMessage);
        console.log('Actual message type:', actualMessage ? actualMessage.type : undefined);
        
        if (actualMessage && actualMessage.type === 'epics-conversion') {
            console.log('✅ ROUTING TO: epics-conversion handler (nested type)');
            await handleEpicsConversion(actualMessage, latestMessageKey, userId, commandId);
            return;
        }
        
        // Default flow: code generation (existing functionality) 
        console.log('✅ ROUTING TO: code generation handler (default flow)');
        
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
                console.log('Code blocks detected, integrating into project...');
                const integratedFiles = await integrateCode(codeBlocks, messageText);
                console.log('Files integrated:', integratedFiles);
                
                // Modify response to indicate files were integrated
                finalResponse = `Code has been integrated into your project:\n${integratedFiles.join('\n')}\n\nOriginal response:\n${claudeResponse}`;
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

async function handleEpicsConversion(message, messageId, userId, commandId) {
    console.log('Processing epics-conversion message:', message);
    console.log('UserId:', userId, 'CommandId:', commandId);
    
    // Setup progress path for keep-alive messages
    const progressPath = userId && commandId ? `progress/${userId}/${commandId}` : 'progress';
    const progressResponseRef = database.ref(progressPath);
    
    // Keep-alive messages array
    const keepAliveMessages = [
        'Claude is analyzing your document...',
        'Processing epics conversion...',
        'Still working on your request...',
        'Generating response...',
        'Almost done...'
    ];
    let keepAliveIndex = 0;
    let keepAliveInterval = null;
    
    try {
        // Send initial processing message
        await progressResponseRef.set({
            messageId: commandId || messageId,
            userId: userId,
            status: 'processing',
            message: 'Started processing your epics conversion request',
            timestamp: new Date().toISOString(),
            type: 'keep-alive'
        });
        console.log('Initial processing message sent to:', progressPath);
        
        // Start keep-alive interval (every 5 seconds)
        keepAliveInterval = setInterval(async () => {
            try {
                const keepAliveMessage = keepAliveMessages[keepAliveIndex % keepAliveMessages.length];
                keepAliveIndex++;
                
                await progressResponseRef.set({
                    messageId: commandId || messageId,
                    userId: userId,
                    status: 'processing',
                    message: keepAliveMessage,
                    timestamp: new Date().toISOString(),
                    type: 'keep-alive'
                });
                console.log('Keep-alive sent:', keepAliveMessage);
            } catch (error) {
                console.error('Error sending keep-alive:', error);
            }
        }, 5000); // 5 seconds
        
        // Extract the content to send to Claude
        const contentToAnalyze = message.content || message.prompt || message.message || JSON.stringify(message);
        
        // Create a specialized prompt for epics conversion
        const epicsPrompt = `Please analyze the following content for epics conversion:

${contentToAnalyze}

Please provide a structured response in JSON format that can be used for epics conversion processing.`;

        // Get Claude API key
        console.log('🔑 EPICS CONVERSION - API KEY DEBUG');
        const config = vscode.workspace.getConfiguration('jaiExtension');
        console.log('Epics config object:', config);
        console.log('Epics config has apiKey:', config.has('apiKey'));
        const apiKey = config.get('apiKey');
        console.log('Epics retrieved API key:', apiKey ? `${apiKey.substring(0, 10)}...` : 'undefined/empty');
        console.log('Epics API key length:', apiKey ? apiKey.length : 0);
        console.log('Epics API key type:', typeof apiKey);
        
        if (!apiKey) {
            console.log('🔑 EPICS API KEY MISSING - throwing error');
            throw new Error('Claude API key not configured');
        }

        // Call Claude API directly
        const Anthropic = require('@anthropic-ai/sdk');
        const anthropic = new Anthropic({ apiKey: apiKey });
        
        const response = await anthropic.messages.create({
            model: 'claude-3-5-sonnet-20241022',
            max_tokens: 2000,
            messages: [{ role: 'user', content: epicsPrompt }]
        });
        
        const claudeResponse = response.content[0].text;
        console.log('Claude epics-conversion response received:', claudeResponse);
        
        // Clear keep-alive interval
        if (keepAliveInterval) {
            clearInterval(keepAliveInterval);
            console.log('Keep-alive interval cleared');
        }
        
        // Send final response to flat /responses path (as before)
        const responseData = {
            messageId: commandId || messageId,
            userId: userId,
            response: claudeResponse,
            message: 'Epics conversion analysis completed',
            timestamp: new Date().toISOString(),
            status: 'completed',
            type: 'epics-conversion-response'
        };
        
        await responseRef.push(responseData);
        console.log('Epics conversion response sent to flat /responses path');
        
    } catch (error) {
        console.error('Error in epics conversion:', error);
        
        // Clear keep-alive interval on error
        if (keepAliveInterval) {
            clearInterval(keepAliveInterval);
            console.log('Keep-alive interval cleared due to error');
        }
        
        // Send error response to flat /responses path (as before)
        const errorResponseData = {
            messageId: commandId || messageId,
            userId: userId,
            response: `Error: ${error.message}`,
            message: 'Epics conversion analysis failed',
            timestamp: new Date().toISOString(),
            status: 'error',
            type: 'epics-conversion-response'
        };
        
        await responseRef.push(errorResponseData);
        console.log('Epics conversion error response sent to flat /responses path');
    }
}

async function handleClaudeRequest(prompt) {
    console.log('🔑 CODE GENERATION - API KEY DEBUG');
    const config = vscode.workspace.getConfiguration('jaiExtension');
    console.log('Code gen config object:', config);
    console.log('Code gen config has apiKey:', config.has('apiKey'));
    const apiKey = config.get('apiKey');
    console.log('Code gen retrieved API key:', apiKey ? `${apiKey.substring(0, 10)}...` : 'undefined/empty');
    console.log('Code gen API key length:', apiKey ? apiKey.length : 0);
    console.log('Code gen API key type:', typeof apiKey);
    
    if (!apiKey) {
        console.log('🔑 CODE GEN API KEY MISSING - throwing error');
        throw new Error('Claude API key not configured');
    }
    
    // Gather comprehensive project context
    const projectContext = await gatherProjectContext();
    
    // Create enhanced prompt with project context
    const hasExistingApp = !projectContext.files.includes('No existing application files found');
    const isNewProject = projectContext.structure.includes('No relevant source files found');
    
    let contextualInstructions = '';
    if (isNewProject || !hasExistingApp) {
        contextualInstructions = `
IMPORTANT - NEW PROJECT DETECTED:
This appears to be a new project with no existing web application structure. When generating code:

1. Create a proper application structure with organized directories:
   - Use 'src/' for JavaScript/TypeScript source code
   - Use 'styles/' or 'css/' for stylesheets  
   - Use 'components/' for reusable UI components
   - Use 'public/' for static assets like HTML files

2. For styling requests (like "change background color"):
   - Create a complete CSS file with meaningful selectors
   - Include HTML structure if needed to demonstrate the styling
   - Use semantic class names and proper CSS organization

3. Create files with meaningful names related to the request:
   - For login-related requests: 'login.html', 'login.css', 'login.js'
   - For general styling: 'styles.css' or 'main.css'
   - For components: descriptive component names

4. Include integration instructions in comments explaining how to use the generated code`;
    } else {
        contextualInstructions = `
EXISTING APPLICATION DETECTED:
This project has existing source files. When generating code:

1. Look for existing files to modify rather than creating new ones
2. Follow the existing project structure and naming conventions
3. Extend existing stylesheets and components where possible
4. Match the existing code style and patterns`;
    }

    // Include CLAUDE.md guidance if available
    let claudeArchitecturalGuidance = '';
    if (projectContext.claudeGuidance && projectContext.claudeGuidance.found) {
        claudeArchitecturalGuidance = `
ARCHITECTURAL GUIDANCE (from ${projectContext.claudeGuidance.file}):
${projectContext.claudeGuidance.content}

IMPORTANT: Follow the architectural guidance above when generating code. This provides specific information about:
- Where different types of files should be placed
- Existing project structure and conventions
- How code should be integrated into this specific project
- File naming and organization patterns

`;
    } else if (projectContext.claudeGuidance && !projectContext.claudeGuidance.found) {
        claudeArchitecturalGuidance = `
NOTE: No CLAUDE.md file found in this project. ${projectContext.claudeGuidance.suggestion}
A CLAUDE.md file would provide specific architectural guidance for code generation.

`;
    }

    const enhancedPrompt = `You are helping with a software development project. Here's the context:

${claudeArchitecturalGuidance}PROJECT STRUCTURE:
${projectContext.structure}

EXISTING FILES:
${projectContext.files}

TECHNOLOGY STACK:
${projectContext.technologies}

CURRENT TASK FROM JIRA:
${prompt}

${contextualInstructions}

CRITICAL INSTRUCTIONS FOR FILE HANDLING:
- Look at the "ACTUAL PROJECT FILES" section above to see exactly which files exist
- Use the EXACT file names that are listed (e.g., if you see "LoginForm.js", use that name, not "Login.js")
- Modify existing files when possible rather than creating new ones
- If creating new files, follow the existing project structure shown above
- NEVER modify files with names starting with "claude-generated" - these are old outputs that should be ignored
- Pay attention to the file locations (src/, components/, styles/, etc.) shown in the detailed listing

GENERAL INSTRUCTIONS:
- Generate complete, production-ready code, not just snippets
- Use proper file organization and meaningful names based on the existing structure
- Include helpful comments and integration guidance
- Ensure code follows modern best practices
- Make the code immediately usable in a real application

Please provide code that creates or enhances a functional web application using the EXACT file names and structure shown above.`;

    const anthropic = new Anthropic({ apiKey: apiKey });
    
    const response = await anthropic.messages.create({
        model: 'claude-3-5-sonnet-20241022',
        max_tokens: 2000, // Increased for more detailed responses
        messages: [{ role: 'user', content: enhancedPrompt }]
    });
    
    return response.content[0].text;
}

function getTargetWorkspaceFolder() {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    
    if (!workspaceFolders || workspaceFolders.length === 0) {
        console.log('❌ No workspace folders available');
        vscode.window.showWarningMessage('Claude Jira Extension: Please open a project folder in VSCode');
        return null;
    }
    
    console.log(`📁 Found ${workspaceFolders.length} workspace folder(s):`);
    workspaceFolders.forEach((folder, index) => {
        console.log(`  ${index + 1}. ${folder.uri.fsPath} (${path.basename(folder.uri.fsPath)})`);
    });
    
    // If there's only one workspace folder, check if it's the extension dev folder
    if (workspaceFolders.length === 1) {
        const folder = workspaceFolders[0];
        const folderPath = folder.uri.fsPath;
        const folderName = path.basename(folderPath).toLowerCase();
        
        // Check if this is the extension development folder
        const isExtensionFolder = folderName.includes('claude') || 
                                 folderName.includes('extension') || 
                                 folderName.includes('vscode-extension') ||
                                 fs.existsSync(path.join(folderPath, 'extension.js'));
        
        if (isExtensionFolder) {
            console.log('⚠️ WARNING: Targeting extension development folder. This is likely not intended for real usage.');
            console.log('⚠️ In production, users should have their own project open, not the extension folder.');
            vscode.window.showWarningMessage('Claude Jira Extension: Currently targeting extension development folder. Open a user project for real usage.');
        }
        
        console.log(`✅ Using single workspace folder: ${folderPath}`);
        return folder;
    }
    
    // If multiple workspaces, try to find the user's project (not the extension's project)
    console.log('🔍 Multiple workspaces detected, selecting user project...');
    for (const folder of workspaceFolders) {
        const folderPath = folder.uri.fsPath;
        const folderName = path.basename(folderPath).toLowerCase();
        
        // Skip if this looks like the extension's development folder
        const isExtensionFolder = folderName.includes('claude') || 
                                 folderName.includes('extension') || 
                                 folderName.includes('vscode-extension') ||
                                 fs.existsSync(path.join(folderPath, 'extension.js'));
        
        if (isExtensionFolder) {
            console.log(`⏭️ Skipping extension development folder: ${folderPath}`);
            continue;
        }
        
        // Use the first non-extension folder
        console.log(`✅ Selected user project folder: ${folderPath}`);
        vscode.window.showInformationMessage(`Claude Jira Extension: Targeting project "${path.basename(folderPath)}"`);
        return folder;
    }
    
    // Fallback to the first folder if no better option found
    const fallbackFolder = workspaceFolders[0];
    console.log(`🔄 No ideal workspace found, using fallback: ${fallbackFolder.uri.fsPath}`);
    vscode.window.showWarningMessage(`Claude Jira Extension: Using fallback workspace "${path.basename(fallbackFolder.uri.fsPath)}"`);
    return fallbackFolder;
}

async function gatherProjectContext() {
    const workspaceFolder = getTargetWorkspaceFolder();
    
    if (!workspaceFolder) {
        return {
            structure: 'No workspace folder available - please open a project in VSCode',
            files: 'No files found',
            technologies: 'Unknown'
        };
    }
    
    const baseDir = workspaceFolder.uri.fsPath;
    
    // Add debug information about workspace targeting
    console.log('=== WORKSPACE TARGETING DEBUG ===');
    console.log('Target workspace folder:', baseDir);
    console.log('Workspace folder name:', path.basename(baseDir));
    
    try {
        // Get project structure
        const structure = await getProjectStructure(baseDir);
        
        // Get key file information
        const keyFiles = await getKeyFiles(baseDir);
        
        // Detect technologies
        const technologies = await detectTechnologies(baseDir);
        
        // Check for CLAUDE.md architectural guidance
        const claudeGuidance = await getClaudeGuidance(baseDir);
        
        return {
            structure: structure,
            files: keyFiles,
            technologies: technologies,
            claudeGuidance: claudeGuidance
        };
    } catch (error) {
        console.error('Error gathering project context:', error);
        return {
            structure: 'Error reading project structure',
            files: 'Error reading files',
            technologies: 'Unknown'
        };
    }
}

async function getProjectStructure(baseDir) {
    try {
        const structure = [];
        
        function scanDirectory(dir, prefix = '', maxDepth = 3, currentDepth = 0) {
            if (currentDepth >= maxDepth) return;
            
            try {
                const items = fs.readdirSync(dir, { withFileTypes: true });
                const filteredItems = items.filter(item => 
                    !item.name.startsWith('.') && 
                    item.name !== 'node_modules' &&
                    !item.name.startsWith('claude-generated') // Ignore generated files
                );
                
                for (const item of filteredItems) {
                    if (item.isDirectory()) {
                        structure.push(`${prefix}📁 ${item.name}/`);
                        // Recursively scan subdirectories
                        const subDir = path.join(dir, item.name);
                        scanDirectory(subDir, prefix + '  ', maxDepth, currentDepth + 1);
                    } else {
                        // Only show relevant file types
                        if (item.name.match(/\.(html|css|js|jsx|ts|tsx|vue|php|json|md)$/)) {
                            structure.push(`${prefix}📄 ${item.name}`);
                        }
                    }
                }
            } catch (error) {
                structure.push(`${prefix}❌ Error reading ${path.basename(dir)}`);
            }
        }
        
        scanDirectory(baseDir);
        
        return structure.length > 0 ? structure.join('\n') : 'No relevant source files found (excluding generated files)';
    } catch (error) {
        return 'Error reading directory structure';
    }
}

async function getKeyFiles(baseDir) {
    const keyFiles = [];
    
    // Check common directories and key files
    const searchPaths = [
        baseDir, // root directory
        path.join(baseDir, 'src'),
        path.join(baseDir, 'app'),
        path.join(baseDir, 'public'),
        path.join(baseDir, 'assets'),
        path.join(baseDir, 'styles'),
        path.join(baseDir, 'css'),
        path.join(baseDir, 'components'),
        path.join(baseDir, 'pages'),
        path.join(baseDir, 'views')
    ];
    
    const keyFileNames = ['package.json', 'index.html', 'main.js', 'app.js', 'index.js', 'style.css', 'styles.css', 'main.css', 'app.css'];
    
    // Look for key files in various directories
    for (const searchPath of searchPaths) {
        if (!fs.existsSync(searchPath)) continue;
        
        for (const fileName of keyFileNames) {
            const filePath = path.join(searchPath, fileName);
            try {
                if (fs.existsSync(filePath)) {
                    const content = fs.readFileSync(filePath, 'utf8');
                    const preview = content.length > 300 ? content.substring(0, 300) + '...' : content;
                    const relativePath = path.relative(baseDir, filePath);
                    keyFiles.push(`${relativePath}:\n${preview}\n`);
                }
            } catch (error) {
                // Skip files that can't be read
            }
        }
    }
    
    // Scan for existing web application files (excluding claude-generated)
    function scanForWebFiles(dir, prefix = '', maxDepth = 4, currentDepth = 0) {
        try {
            if (currentDepth >= maxDepth) return [];
            
            const items = fs.readdirSync(dir, { withFileTypes: true });
            const webFiles = [];
            
            for (const item of items) {
                if (item.name.startsWith('claude-generated') || 
                    item.name.startsWith('.') || 
                    item.name === 'node_modules') {
                    continue;
                }
                
                if (item.isFile() && item.name.match(/\.(html|css|js|jsx|ts|tsx|vue|php)$/)) {
                    const fullPath = prefix + item.name;
                    webFiles.push({
                        name: item.name,
                        path: fullPath,
                        type: path.extname(item.name).substring(1),
                        location: prefix || 'root/'
                    });
                } else if (item.isDirectory() && currentDepth < maxDepth - 1) {
                    const subDir = path.join(dir, item.name);
                    const subFiles = scanForWebFiles(subDir, prefix + item.name + '/', maxDepth, currentDepth + 1);
                    webFiles.push(...subFiles);
                }
            }
            
            return webFiles;
        } catch (error) {
            console.error('Error scanning directory:', dir, error);
            return [];
        }
    }
    
    const webFiles = scanForWebFiles(baseDir);
    if (webFiles.length > 0) {
        // Group by type for better organization
        const byType = {};
        webFiles.forEach(file => {
            if (!byType[file.type]) byType[file.type] = [];
            byType[file.type].push(file);
        });
        
        const fileDetails = [];
        for (const [type, files] of Object.entries(byType)) {
            const fileList = files.map(f => `${f.path}`).join(', ');
            fileDetails.push(`${type.toUpperCase()} files: ${fileList}`);
        }
        
        keyFiles.push(`\n=== ACTUAL PROJECT FILES ===`);
        keyFiles.push(fileDetails.join('\n'));
        keyFiles.push(`\nTotal files found: ${webFiles.length}`);
        
        // Also provide a detailed file listing
        keyFiles.push(`\nDETAILED FILE LISTING:`);
        webFiles.forEach(file => {
            keyFiles.push(`- ${file.path} (${file.type} in ${file.location})`);
        });
    } else {
        keyFiles.push(`\n=== NO PROJECT FILES FOUND ===`);
        keyFiles.push(`This suggests either:`);
        keyFiles.push(`1. No web application files exist yet`);
        keyFiles.push(`2. Files are in a directory not being scanned`);
        keyFiles.push(`3. Target workspace detection issue`);
    }
    
    return keyFiles.length > 0 ? 
        keyFiles.join('\n') : 
        'No existing application files found - this appears to be a new project or extension-only project';
}

async function detectTechnologies(baseDir) {
    const technologies = [];
    
    try {
        // Check package.json for dependencies
        const packageJsonPath = path.join(baseDir, 'package.json');
        if (fs.existsSync(packageJsonPath)) {
            const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
            const deps = { ...packageJson.dependencies, ...packageJson.devDependencies };
            
            if (deps['react']) technologies.push('React');
            if (deps['vue']) technologies.push('Vue.js');
            if (deps['angular']) technologies.push('Angular');
            if (deps['express']) technologies.push('Express.js');
            if (deps['typescript']) technologies.push('TypeScript');
            if (deps['webpack']) technologies.push('Webpack');
            if (deps['tailwindcss']) technologies.push('Tailwind CSS');
            if (deps['bootstrap']) technologies.push('Bootstrap');
            if (deps['@anthropic-ai/sdk']) technologies.push('Claude AI SDK');
        }
        
        // Check for common files
        const files = fs.readdirSync(baseDir);
        if (files.some(f => f.endsWith('.html'))) technologies.push('HTML');
        if (files.some(f => f.endsWith('.css'))) technologies.push('CSS');
        if (files.some(f => f.endsWith('.js'))) technologies.push('JavaScript');
        if (files.some(f => f.endsWith('.ts') || f.endsWith('.tsx'))) technologies.push('TypeScript');
        if (files.some(f => f.endsWith('.jsx'))) technologies.push('JSX/React');
        
    } catch (error) {
        technologies.push('Unable to detect technologies');
    }
    
    return technologies.length > 0 ? technologies.join(', ') : 'Plain HTML/CSS/JavaScript';
}

async function getClaudeGuidance(baseDir) {
    // Look for CLAUDE.md or claude.md files
    const possibleFiles = ['CLAUDE.md', 'claude.md', 'Claude.md', '.claude/CLAUDE.md'];
    
    for (const fileName of possibleFiles) {
        const filePath = path.join(baseDir, fileName);
        try {
            if (fs.existsSync(filePath)) {
                const content = fs.readFileSync(filePath, 'utf8');
                console.log(`Found Claude guidance file: ${fileName}`);
                return {
                    found: true,
                    file: fileName,
                    content: content
                };
            }
        } catch (error) {
            console.log(`Error reading ${fileName}:`, error);
        }
    }
    
    // Also check in common subdirectories
    const subdirectories = ['docs', '.vscode', 'documentation'];
    for (const subdir of subdirectories) {
        for (const fileName of possibleFiles) {
            const filePath = path.join(baseDir, subdir, fileName);
            try {
                if (fs.existsSync(filePath)) {
                    const content = fs.readFileSync(filePath, 'utf8');
                    console.log(`Found Claude guidance file: ${subdir}/${fileName}`);
                    return {
                        found: true,
                        file: `${subdir}/${fileName}`,
                        content: content
                    };
                }
            } catch (error) {
                // Continue searching
            }
        }
    }
    
    return {
        found: false,
        suggestion: 'Consider creating a CLAUDE.md file in your project root to provide architectural guidance for code generation'
    };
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

async function integrateCode(codeBlocks, originalPrompt) {
    const workspaceFolder = getTargetWorkspaceFolder();
    
    if (!workspaceFolder) {
        console.log('No target workspace folder found');
        return ['No workspace folder available - please open a project in VSCode'];
    }
    
    const baseDir = workspaceFolder.uri.fsPath;
    const context = analyzePromptContext(originalPrompt);
    const integratedFiles = [];
    
    // Try to find and modify existing files first
    for (let i = 0; i < codeBlocks.length; i++) {
        const block = codeBlocks[i];
        const targetFile = await findTargetFile(baseDir, context, block);
        
        if (targetFile) {
            // Modify existing file
            const result = await modifyExistingFile(targetFile, block, context);
            integratedFiles.push(result);
        } else {
            // Create new file with intelligent naming and structure
            const result = await createIntegratedFile(baseDir, block, context, i);
            integratedFiles.push(result);
        }
    }
    
    return integratedFiles;
}

function analyzePromptContext(prompt) {
    const lowercasePrompt = prompt.toLowerCase();
    
    const context = {
        type: 'general',
        component: null,
        action: null,
        technology: [],
        keywords: []
    };
    
    // Detect component/feature
    if (lowercasePrompt.includes('login')) context.component = 'login';
    else if (lowercasePrompt.includes('signup') || lowercasePrompt.includes('register')) context.component = 'signup';
    else if (lowercasePrompt.includes('dashboard')) context.component = 'dashboard';
    else if (lowercasePrompt.includes('profile')) context.component = 'profile';
    else if (lowercasePrompt.includes('navigation') || lowercasePrompt.includes('nav')) context.component = 'navigation';
    else if (lowercasePrompt.includes('header')) context.component = 'header';
    else if (lowercasePrompt.includes('footer')) context.component = 'footer';
    
    // Detect action type
    if (lowercasePrompt.includes('background') || lowercasePrompt.includes('color') || lowercasePrompt.includes('style')) {
        context.action = 'styling';
        context.technology.push('css');
    }
    if (lowercasePrompt.includes('button') || lowercasePrompt.includes('form') || lowercasePrompt.includes('input')) {
        context.action = 'ui';
        context.technology.push('html');
    }
    if (lowercasePrompt.includes('function') || lowercasePrompt.includes('api') || lowercasePrompt.includes('logic')) {
        context.action = 'functionality';
        context.technology.push('javascript');
    }
    
    // Extract keywords
    const words = prompt.split(/\s+/).filter(word => word.length > 3);
    context.keywords = words.slice(0, 5); // Keep first 5 meaningful words
    
    return context;
}

async function findTargetFile(baseDir, context, codeBlock) {
    const searchPatterns = [];
    const fileExt = getFileExtension(codeBlock.language);
    
    // Priority order: src/, app/, components/, styles/, then root
    const priorityDirs = ['src', 'app', 'components', 'styles', 'css', 'public', 'assets'];
    
    if (context.component) {
        // Look for component-specific files in priority directories
        for (const dir of priorityDirs) {
            searchPatterns.push(`${dir}/**/*${context.component}*.${fileExt}`);
            searchPatterns.push(`${dir}/${context.component}*.${fileExt}`);
        }
        // Then check root
        searchPatterns.push(`**/*${context.component}*.${fileExt}`);
    }
    
    if (context.action === 'styling') {
        // Look for CSS files in priority order
        for (const dir of ['styles', 'css', 'src', 'app', 'public']) {
            searchPatterns.push(`${dir}/**/*.css`);
            searchPatterns.push(`${dir}/styles.css`, `${dir}/style.css`, `${dir}/main.css`);
        }
        searchPatterns.push('**/styles.css', '**/style.css', '**/*.css');
    }
    
    if (context.technology.includes('javascript')) {
        // Look for JS files in source directories
        for (const dir of ['src', 'app', 'components']) {
            searchPatterns.push(`${dir}/**/*.js`, `${dir}/**/*.jsx`, `${dir}/**/*.ts`, `${dir}/**/*.tsx`);
        }
    }
    
    // Search for files matching patterns, excluding generated files
    for (const pattern of searchPatterns) {
        try {
            const files = await vscode.workspace.findFiles(
                pattern, 
                '**/node_modules/**,**/claude-generated*' // Exclude node_modules and generated files
            );
            
            if (files.length > 0) {
                // Sort by priority (prefer src/, app/, components/ over root)
                const sortedFiles = files.sort((a, b) => {
                    const aPath = a.fsPath.toLowerCase();
                    const bPath = b.fsPath.toLowerCase();
                    
                    // Give higher priority to files in source directories
                    const aPriority = priorityDirs.some(dir => aPath.includes(`/${dir}/`)) ? 1 : 0;
                    const bPriority = priorityDirs.some(dir => bPath.includes(`/${dir}/`)) ? 1 : 0;
                    
                    if (aPriority !== bPriority) return bPriority - aPriority;
                    
                    // Shorter paths (closer to expected location) get priority
                    return aPath.length - bPath.length;
                });
                
                console.log(`Found target file: ${sortedFiles[0].fsPath} for pattern: ${pattern}`);
                return sortedFiles[0].fsPath;
            }
        } catch (error) {
            console.log('Search pattern failed:', pattern, error);
        }
    }
    
    return null;
}

async function modifyExistingFile(filePath, codeBlock, context) {
    try {
        const existingContent = fs.readFileSync(filePath, 'utf8');
        let modifiedContent;
        
        if (context.action === 'styling') {
            // Append CSS rules
            modifiedContent = existingContent + '\n\n/* Added by Claude from Jira request */\n' + codeBlock.code;
        } else {
            // For other file types, append with comments
            const comment = getCommentStyle(path.extname(filePath));
            modifiedContent = existingContent + '\n\n' + comment.start + ' Added by Claude from Jira request ' + comment.end + '\n' + codeBlock.code;
        }
        
        fs.writeFileSync(filePath, modifiedContent);
        
        // Ensure VSCode refreshes the file if it's already open
        await refreshFileInVSCode(filePath);
        
        // Open/show the modified file
        const document = await vscode.workspace.openTextDocument(filePath);
        await vscode.window.showTextDocument(document);
        
        return `Modified existing file: ${path.basename(filePath)}`;
    } catch (error) {
        console.error('Error modifying file:', error);
        return `Error modifying ${path.basename(filePath)}: ${error.message}`;
    }
}

async function createIntegratedFile(baseDir, codeBlock, context, index) {
    // Create organized directory structure
    let targetDir = baseDir;
    let filename;
    
    if (context.component) {
        if (context.action === 'styling') {
            targetDir = path.join(baseDir, 'styles');
            filename = `${context.component}.css`;
        } else if (context.technology.includes('html')) {
            targetDir = path.join(baseDir, 'components');
            filename = `${context.component}.html`;
        } else if (context.technology.includes('javascript')) {
            targetDir = path.join(baseDir, 'src');
            filename = `${context.component}.js`;
        } else {
            targetDir = path.join(baseDir, 'generated');
            filename = `${context.component}.${getFileExtension(codeBlock.language)}`;
        }
    } else {
        // Fallback to organized structure
        const extension = getFileExtension(codeBlock.language);
        if (extension === 'css') {
            targetDir = path.join(baseDir, 'styles');
        } else if (extension === 'js') {
            targetDir = path.join(baseDir, 'src');
        } else if (extension === 'html') {
            targetDir = path.join(baseDir, 'components');
        } else {
            targetDir = path.join(baseDir, 'generated');
        }
        filename = `generated-${Date.now()}-${index + 1}.${extension}`;
    }
    
    // Ensure directory exists
    if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
    }
    
    const filePath = path.join(targetDir, filename);
    
    try {
        // Add helpful header comment
        const comment = getCommentStyle('.' + getFileExtension(codeBlock.language));
        const header = comment.start + ` Generated by Claude from Jira request\n` + 
                      comment.start + ` Context: ${context.component || 'general'} ${context.action || 'code'}\n` +
                      comment.start + ` Integration: ${getIntegrationHint(context, filename)} ` + comment.end + '\n\n';
        
        const contentWithHeader = header + codeBlock.code;
        fs.writeFileSync(filePath, contentWithHeader);
        
        // Ensure VSCode sees the new file
        await refreshFileInVSCode(filePath);
        
        // Open the file in VSCode
        const document = await vscode.workspace.openTextDocument(filePath);
        await vscode.window.showTextDocument(document);
        
        return `Created: ${path.relative(baseDir, filePath)}`;
    } catch (error) {
        console.error('Error creating file:', error);
        return `Error creating ${filename}: ${error.message}`;
    }
}

function getCommentStyle(extension) {
    const styles = {
        '.css': { start: '/* ', end: ' */' },
        '.js': { start: '// ', end: '' },
        '.ts': { start: '// ', end: '' },
        '.html': { start: '<!-- ', end: ' -->' },
        '.php': { start: '// ', end: '' },
        '.py': { start: '# ', end: '' },
        '.java': { start: '// ', end: '' },
        '.cpp': { start: '// ', end: '' },
        '.c': { start: '// ', end: '' }
    };
    return styles[extension] || { start: '// ', end: '' };
}

function getIntegrationHint(context, filename) {
    if (context.action === 'styling') {
        return `Link this CSS file in your HTML: <link rel="stylesheet" href="${filename}">`;
    } else if (context.technology.includes('html')) {
        return `Include this component in your main application`;
    } else if (context.technology.includes('javascript')) {
        return `Import this module: import { ... } from './${filename}';`;
    }
    return `Integrate this file into your application as needed`;
}

async function refreshFileInVSCode(filePath) {
    try {
        const fileUri = vscode.Uri.file(filePath);
        
        // Check if the file is already open in an editor
        const openEditors = vscode.window.visibleTextEditors;
        const openEditor = openEditors.find(editor => editor.document.uri.fsPath === filePath);
        
        if (openEditor) {
            console.log(`Refreshing open file in VSCode: ${path.basename(filePath)}`);
            
            // Method 1: Try to trigger a reload by reopening the document
            const document = await vscode.workspace.openTextDocument(fileUri);
            
            // If the document was already open and has unsaved changes, this can be tricky
            // VSCode might show a dialog asking to reload or keep changes
            
            // Method 2: Force refresh using workbench command (if available)
            try {
                await vscode.commands.executeCommand('workbench.action.files.revert', fileUri);
                console.log(`Successfully reverted/refreshed: ${path.basename(filePath)}`);
            } catch (revertError) {
                console.log(`Could not revert file (this is often normal): ${revertError.message}`);
            }
            
            // Method 3: Show information to user about the refresh
            vscode.window.showInformationMessage(
                `File ${path.basename(filePath)} has been updated by Claude. ` +
                `If you don't see changes, try closing and reopening the file.`
            );
        } else {
            console.log(`File not currently open in editor: ${path.basename(filePath)}`);
        }
    } catch (error) {
        console.error('Error refreshing file in VSCode:', error);
        // Don't throw - this is a nice-to-have feature
    }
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