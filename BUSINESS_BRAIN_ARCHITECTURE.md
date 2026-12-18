# BUSINESS_BRAIN_ARCHITECTURE.md - Complete Business Brain Documentation

## OVERVIEW

Every customer of Ghost Offers Studio receives an isolated Business Brain - a knowledge base where they can store business documents, data, and information that AI agents can access. The Business Brain provides:

- **Document ingestion** - Upload PDF, DOCX, XLSX, CSV, TXT, Markdown, JSON files
- **Full-text search** - GIN-indexed search across all documents
- **Chunked retrieval** - Documents split into searchable chunks
- **Agent-specific memory** - Per-agent key-value storage
- **Shared brain** - Option to share knowledge across agents
- **Conversation history** - Track agent conversations
- **Tenant isolation** - Complete data isolation per customer

## BRAIN CREATION

### Automatic Creation

**Trigger:** `studio_registration` on `users` table

**Function:** `studio_new_brain()`

**Logic:**
```sql
CREATE OR REPLACE FUNCTION studio_new_brain() RETURNS trigger LANGUAGE plpgsql AS $brain$
BEGIN
  IF NEW.role='member' THEN
    INSERT INTO ai_brains(user_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $brain$;
```

**Execution:** Automatically runs when a new user is created with role='member'

**Manual Creation:** Also runs on existing members via migration:
```sql
INSERT INTO ai_brains(user_id) SELECT id FROM users WHERE role='member' ON CONFLICT DO NOTHING;
```

### Brain Structure

**Table:** `ai_brains`

**Primary Key:** `user_id` (UUID)

**Columns:**
- `user_id` (UUID) - Foreign key to users (primary key)
- `profile` (JSONB) - Business profile data
- `memory_enabled` (BOOLEAN) - Memory enabled flag (default: true)
- `allow_support` (BOOLEAN) - Support access flag (default: false)
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- One-to-one with `users` (user_id)
- One-to-many with `ai_documents`
- One-to-many with `ai_chunks`

**RLS:** Enabled (private table)

### Business Profile

**Storage:** `ai_brains.profile` (JSONB)

**Purpose:** Store business information that agents can reference

**Example Structure:**
```json
{
  "company_name": "Acme Corp",
  "industry": "Technology",
  "products": ["Product A", "Product B"],
  "services": ["Consulting", "Support"],
  "target_audience": "Small businesses",
  "value_proposition": "AI-powered automation",
  "contact": {
    "email": "contact@acme.com",
    "phone": "+1234567890"
  }
}
```

## DOCUMENT INGESTION

### Supported Formats

| Format | Extension | Status |
|--------|-----------|--------|
| PDF | .pdf | Supported |
| Microsoft Word | .docx | Supported |
| Microsoft Excel | .xlsx | Supported |
| CSV | .csv | Supported |
| Plain Text | .txt | Supported |
| Markdown | .md | Supported |
| JSON | .json | Supported |

### Document Storage

**Table:** `ai_documents`

**Primary Key:** `id` (UUID)

**Unique:** (user_id, id)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `name` (TEXT) - Document name
- `body` (BYTEA) - Document content (binary)
- `status` (TEXT) - 'queued', 'processing', 'indexed', 'failed'
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `started_at` (TIMESTAMPTZ) - Processing start timestamp
- `indexed_at` (TIMESTAMPTZ) - Indexing completion timestamp

**Indexes:**
- `ai_document_queue` - (status, created_at) for queue processing

**Relationships:**
- Many-to-one with `users` (user_id)
- One-to-many with `ai_chunks`

**RLS:** Enabled (private table)

### Ingestion Flow

**File:** `server/src/services/brain-extract.js`

**Steps:**

1. **Upload Document**
   - User uploads file via API
   - File stored in `ai_documents.body` as BYTEA
   - Status set to 'queued'

2. **Process Document**
   - Background worker picks up 'queued' documents
   - Status updated to 'processing'
   - `started_at` timestamp set

3. **Extract Text**
   - Based on file type:
     - PDF: PDF parsing library
     - DOCX: DOCX parsing library
     - XLSX: Excel parsing library
     - CSV/JSON/TXT/MD: Direct text extraction
   - Text extracted from binary content

4. **Chunk Document**
   - Text split into chunks (typically 500-1000 characters)
   - Chunks stored in `ai_chunks` table
   - Each chunk has position for ordering

5. **Index Chunks**
   - Full-text search index created via GIN
   - Status updated to 'indexed'
   - `indexed_at` timestamp set

6. **Error Handling**
   - On failure, status set to 'failed'
   - Error logged for debugging
   - User notified of failure

### Chunk Storage

**Table:** `ai_chunks`

**Primary Key:** (document_id, position)

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `document_id` (UUID) - Foreign key to ai_documents
- `position` (INTEGER) - Chunk position in document
- `content` (TEXT) - Chunk text content

**Indexes:**
- `ai_search` - GIN index on to_tsvector('simple', content)
- `ai_chunks_owner` - (user_id) for tenant isolation

**Relationships:**
- Many-to-one with `ai_documents` (document_id)
- Many-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### Chunking Strategy

**Purpose:** Split documents into searchable segments

**Strategy:**
- Fixed-size chunks (500-1000 characters)
- Overlap between chunks (typically 100 characters)
- Preserve word boundaries
- Maintain context

**Benefits:**
- Faster search
- More relevant results
- Better context for AI

## KNOWLEDGE INDEXING

### Full-Text Search

**Index:** GIN index on `to_tsvector('simple', content)`

**Purpose:** Enable fast full-text search across all chunks

**Query Example:**
```sql
SELECT content
FROM ai_chunks
WHERE user_id = $1
  AND to_tsvector('simple', content) @@ plainto_tsquery('simple', $2)
ORDER BY ts_rank(to_tsvector('simple', content), plainto_tsquery('simple', $2)) DESC
LIMIT 10;
```

### Search Service

**File:** `server/src/services/brain-runtime.js`

**Functions:**
- `searchBrain(userId, query, limit)` - Search brain for relevant chunks
- `getDocument(userId, documentId)` - Retrieve specific document
- `listDocuments(userId, status)` - List user's documents

### Retrieval Strategy

**Context Window:**
- Retrieve top N relevant chunks (typically 5-10)
- Rank by relevance score
- Include surrounding chunks for context
- Limit total tokens to fit model context

## MEMORY SYSTEM

### Agent-Specific Memory

**Table:** `ai_memories`

**Primary Key:** (user_id, agent_id, key)

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `key` (TEXT) - Memory key
- `value` (TEXT) - Memory value
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- Many-to-one with `ai_agent_subscriptions` (user_id, agent_id)

**RLS:** Enabled (private table)

**Purpose:** Store key-value pairs specific to an agent

**Use Cases:**
- User preferences
- Agent state
- Conversation context
- Learned information

### Shared Brain

**Control:** `share_brain` flag in `ai_agent_subscriptions`

**Behavior:**
- When `share_brain = true`: Agent can access Business Brain documents
- When `share_brain = false`: Agent can only access its own memory
- Default: true

**Implementation:**
- Checked during agent execution
- Determines whether to include brain search in context
- Per-agent configuration

### Memory Operations

**Service:** `server/src/services/brain-runtime.js`

**Functions:**
- `setMemory(userId, agentId, key, value)` - Set memory value
- `getMemory(userId, agentId, key)` - Get memory value
- `deleteMemory(userId, agentId, key)` - Delete memory value
- `listMemory(userId, agentId)` - List all memory for agent

## CONVERSATION HISTORY

### Conversation Storage

**Table:** `ai_conversations`

**Primary Key:** `id` (UUID)

**Unique:** (user_id, agent_id, id)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `title` (TEXT) - Conversation title
- `summary` (TEXT) - Conversation summary
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- Many-to-one with `ai_agent_subscriptions` (user_id, agent_id)
- One-to-many with `ai_agent_executions`

**RLS:** Enabled (private table)

### Conversation Linking

**Storage:** `ai_agent_executions.conversation_id` (UUID)

**Purpose:** Link executions to conversations

**Index:** `ai_turns` - (conversation_id, created_at)

**Behavior:**
- Each execution can be part of a conversation
- Conversations track message history
- Enables context continuity

### Conversation Management

**Service:** `server/src/services/brain-runtime.js`

**Functions:**
- `createConversation(userId, agentId, title)` - Create new conversation
- `updateConversation(conversationId, summary)` - Update conversation summary
- `getConversation(userId, agentId, conversationId)` - Get conversation details
- `listConversations(userId, agentId)` - List user's conversations

## DATA ISOLATION

### Tenant Isolation

**Principle:** Every customer's data is isolated by user_id

**Implementation:**
- All brain tables have user_id foreign key
- RLS policies restrict access to own data
- Backend checks enforce user_id in WHERE clauses
- Cross-tenant access prevented at multiple layers

### RLS Policies

**Example Policy for ai_brains:**
```sql
CREATE POLICY brain_isolation ON ai_brains
  FOR ALL USING (user_id = current_user_id());
```

**Applied Tables:**
- `ai_brains`
- `ai_documents`
- `ai_chunks`
- `ai_memories`
- `ai_conversations`

### Backend Checks

**Service:** `server/src/services/business-brain.js`

**Pattern:**
```javascript
async function getDocuments(userId) {
  return await query(
    'SELECT * FROM ai_documents WHERE user_id = $1',
    [userId]
  );
}
```

**Always:** Include user_id in WHERE clauses

## MCP ACCESS

### Support Access

**Control:** `allow_support` flag in `ai_brains`

**Purpose:** Allow support agents to access Business Brain for troubleshooting

**Behavior:**
- When `allow_support = true`: Support can read brain data
- When `allow_support = false`: Support cannot access brain
- Default: false

**Implementation:**
- Checked in MCP authorization
- Determines brain access scope
- Per-customer configuration

### MCP Scopes

**Brain Scopes:**
- `brain:read` - Read Business Brain documents
- `brain:write` - Write to Business Brain (add documents, update memory)

**Authorization:**
- Scopes granted in OAuth token
- Checked during MCP requests
- Enforced by backend

## UPDATES

### Document Updates

**Flow:**
1. User uploads new version of document
2. Old document marked for deletion (or kept as version)
3. New document processed and indexed
4. Chunks replaced
5. Search index updated

**Status:** Document versioning not fully implemented

### Memory Updates

**Flow:**
1. Agent or user updates memory
2. `ai_memories` row updated
3. `updated_at` timestamp set
4. Changes immediately available

### Profile Updates

**Flow:**
1. User updates business profile
2. `ai_brains.profile` JSONB updated
3. `updated_at` timestamp set
4. Changes immediately available

## DELETION

### Document Deletion

**Cascade:** Deleting a document deletes its chunks

**Flow:**
1. User requests document deletion
2. `ai_documents` row deleted
3. CASCADE deletes associated `ai_chunks` rows
4. Search index automatically updated

### Brain Deletion

**Cascade:** Deleting a user deletes their brain

**Flow:**
1. User account deleted
2. CASCADE deletes `ai_brains` row
3. CASCADE deletes all `ai_documents`
4. CASCADE deletes all `ai_chunks`
5. CASCADE deletes all `ai_memories`
6. CASCADE deletes all `ai_conversations`

### Memory Deletion

**Flow:**
1. Agent subscription deleted
2. CASCADE deletes associated `ai_memories`
3. CASCADE deletes associated `ai_conversations`

## PERMISSION MANAGEMENT

### Read Access

**Who can read:**
- User (owner) - Always
- Agents with subscription - If share_brain = true
- MCP clients - If brain:read scope granted
- Support - If allow_support = true

### Write Access

**Who can write:**
- User (owner) - Always
- Agents - Only to their own memory (ai_memories)
- MCP clients - If brain:write scope granted
- Support - Never

### Access Control

**Service:** `server/src/services/business-brain.js`

**Functions:**
- `canReadBrain(userId, requesterId)` - Check read access
- `canWriteBrain(userId, requesterId)` - Check write access
- `canAccessMemory(userId, agentId, requesterId)` - Check memory access

## MULTI-AGENT KNOWLEDGE SHARING

### Shared Brain Pattern

**Scenario:** Multiple agents belonging to one customer share authorized business knowledge

**Implementation:**
1. Customer uploads documents to Business Brain
2. All agents with `share_brain = true` can access documents
3. Each agent has its own memory in `ai_memories`
4. Agents can learn from shared documents
5. Agents maintain separate conversation histories

### Agent-Specific Memory

**Purpose:** Allow agents to have private knowledge

**Implementation:**
- Memory stored in `ai_memories` with (user_id, agent_id, key) primary key
- Each agent has isolated memory space
- Memory not shared between agents
- Memory persists across conversations

### Hybrid Approach

**Typical Setup:**
- Business Brain: Shared documents (company info, policies, products)
- Agent Memory: Agent-specific state, preferences, learned info
- Conversation History: Per-conversation context

## SERVICES

### Business Brain Service

**File:** `server/src/services/business-brain.js`

**Functions:**
- `getBrain(userId)` - Get brain profile
- `updateProfile(userId, profile)` - Update business profile
- `uploadDocument(userId, name, content)` - Upload document
- `deleteDocument(userId, documentId)` - Delete document
- `searchDocuments(userId, query)` - Search documents
- `getDocumentChunks(userId, documentId)` - Get document chunks

### Brain Registry Service

**File:** `server/src/services/brain-registry.js`

**Functions:**
- `listDocuments(userId, status)` - List documents
- `getDocument(userId, documentId)` - Get document details
- `updateDocumentStatus(userId, documentId, status)` - Update status

### Brain Extract Service

**File:** `server/src/services/brain-extract.js`

**Functions:**
- `extractText(documentId, content, mimeType)` - Extract text from document
- `chunkText(text, chunkSize, overlap)` - Split text into chunks
- `processQueuedDocuments()` - Process queued documents (background worker)

### Brain Runtime Service

**File:** `server/src/services/brain-runtime.js`

**Functions:**
- `searchBrain(userId, query, limit)` - Search brain
- `getContextForExecution(userId, agentId, query)` - Get context for agent execution
- `setMemory(userId, agentId, key, value)` - Set memory
- `getMemory(userId, agentId, key)` - Get memory
- `createConversation(userId, agentId, title)` - Create conversation
- `updateConversation(conversationId, summary)` - Update conversation

### Brain Tools Service

**File:** `server/src/services/brain-tools.js`

**Functions:**
- `toolSearchBrain(userId, query)` - Tool function for brain search
- `toolReadDocument(userId, documentId)` - Tool function for reading document
- `toolWriteMemory(userId, agentId, key, value)` - Tool function for writing memory

## API ENDPOINTS

### Brain Endpoints

**File:** `server/src/routes/brains.js`

**Routes:**
- `GET /api/brains` - Get brain profile
- `PUT /api/brains` - Update brain profile
- `POST /api/brains/documents` - Upload document
- `GET /api/brains/documents` - List documents
- `GET /api/brains/documents/:id` - Get document
- `DELETE /api/brains/documents/:id` - Delete document
- `GET /api/brains/search` - Search brain
- `GET /api/brains/memory` - List memory
- `PUT /api/brains/memory/:key` - Set memory
- `DELETE /api/brains/memory/:key` - Delete memory

## FRONTEND INTEGRATION

### Business Brain Page

**File:** `client/src/pages/member/BusinessBrain.jsx`

**Features:**
- Document upload
- Document list
- Document preview
- Search interface
- Memory management
- Profile editing

### Agent Integration

**File:** `client/src/pages/member/Studio.jsx`

**Features:**
- Agent configuration
- Brain access settings
- Memory viewing
- Conversation history

## IMPLEMENTATION STATUS

### Implemented

- Automatic brain creation on registration
- Document ingestion (PDF, DOCX, XLSX, CSV, TXT, MD, JSON)
- Document chunking
- Full-text search with GIN index
- Agent-specific memory
- Shared brain support
- Conversation history
- Tenant isolation (RLS + backend checks)
- MCP access control
- Support access flag

### Partially Implemented

- Document versioning (basic support, no full versioning system)
- Document processing queue (implemented, but no retry logic)

### Not Implemented

- Document versioning with history
- Advanced search (filters, faceting)
- Document sharing between users
- Brain analytics (usage statistics)
- Document export
- Bulk operations

## SECURITY CONSIDERATIONS

### Data Isolation

- All data scoped to user_id
- RLS policies on all brain tables
- Backend checks on all queries
- Cross-tenant access prevented

### File Upload Security

- File type validation
- File size limits
- Content scanning (not implemented)
- Path traversal prevention

### Search Security

- Search scoped to user_id
- No cross-user search
- No injection via search query

## PERFORMANCE CONSIDERATIONS

### Indexing

- GIN index on to_tsvector for fast search
- Index on user_id for tenant isolation
- Index on status for queue processing

### Chunking

- Fixed-size chunks for predictable performance
- Overlap for context preservation
- Position ordering for reconstruction

### Caching

**Status:** No caching implemented

**Future Enhancement:** Cache search results for common queries

## MONITORING

### Metrics Tracked

- Document ingestion counts
- Search query counts
- Memory operations
- Conversation counts
- Processing times

### Logging

- Document processing logs
- Search query logs
- Error logs
- Audit logs
