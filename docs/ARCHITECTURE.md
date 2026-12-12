# Architecture

## Goal

Kugou Toolkit is a collection of related music-workflow tools, not a single-purpose exporter. The architecture must allow additional tools to be introduced without rewriting the core.

## Layers

### 1. Core

The core contains reusable, platform-independent building blocks:

- module registration and discovery
- shared validation and error conventions
- common data models
- capability checks

The core must not contain UI-specific code or hard-code a single external service.

### 2. Feature modules

Each feature owns one clearly defined user task. A module should declare its identifier, display name, category, version, and capabilities.

Potential feature areas must be confirmed against the actual product requirements before implementation. Names in this document are architectural examples, not a claim that those features already exist.

### 3. Adapters

Adapters isolate external platforms, APIs, file formats, and storage providers. This prevents external service changes from leaking into unrelated features.

### 4. Presentation

The presentation layer will provide a consistent mobile-first interface. It should call feature modules through stable interfaces rather than reaching into their internal implementation.

## Current implementation

`src/core/module-registry.js` provides:

- module registration
- duplicate identifier protection
- module lookup and listing
- category filtering
- unregistering
- frozen module metadata

It intentionally does not perform network requests or interact with user accounts.

## Design constraints

- Keep runtime dependencies at zero until a concrete need is demonstrated.
- Validate external input at adapter boundaries.
- Keep feature modules independently testable.
- Do not describe a module as complete until its real workflow and failure cases have been tested.
