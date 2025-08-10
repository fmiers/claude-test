# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

- `npm run lint` - Run ESLint to check code quality
- `npm run pretest` - Run lint before tests
- `npm run test` - Run tests using the test runner
- `F5` in VS Code - Launch extension in Extension Development Host for testing

## Architecture Overview

This is a VS Code extension that integrates Claude AI with Jira via Firebase as a communication relay.

### Core Components

- **extension.js** - Main extension entry point with two primary functions:
  - Direct Claude interaction via command palette (`Send to Claude`)
  - Firebase relay system for external Jira integration
- **Firebase Integration** - Real-time database connection for message passing between Jira and VS Code
- **Claude API** - Direct integration using Anthropic SDK (@anthropic-ai/sdk)

### Key Features

1. **Direct Claude Commands**: Users can send prompts directly to Claude via command palette
2. **Firebase Message Relay**: Listens for messages from external systems (Jira) and processes them through Claude
3. **Code Integration**: Automatically creates/modifies files based on Claude responses with code blocks
4. **Smart File Management**: Analyzes project structure and integrates generated code appropriately

### Project Structure Logic

The extension analyzes the target workspace and:
- Scans for existing files in src/, components/, styles/, etc.
- Creates organized directory structure (src/, styles/, components/) for new files
- Modifies existing files when appropriate rather than creating duplicates
- Excludes files starting with "claude-generated" from analysis

### Configuration

- `jaiExtension.apiKey` - Claude API key (stored in VS Code settings)
- Firebase service account key expected at `./firebase-key.json`
- Firebase database URL: `https://skipperrelay-default-rtdb.europe-west1.firebasedatabase.app`

### File Integration Strategy

When Claude returns code blocks:
1. Attempts to modify existing relevant files first
2. Creates new files with meaningful names based on context
3. Uses directory structure: styles/ for CSS, src/ for JS, components/ for HTML
4. Adds integration hints and comments to generated code

### Important Implementation Details

- Uses Firebase Admin SDK for server-side authentication
- Handles workspace folder detection (skips extension development folder)
- Provides comprehensive project context to Claude for better code generation
- Opens modified/created files automatically in VS Code editor