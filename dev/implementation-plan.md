# Stockroom — Master Technical Implementation Plan

**Project:** Stockroom (Retail Gift & Home Décor Inventory Management Web App)  
**Author:** Principal Full-Stack Software Architect & Technical Lead  
**Document Status:** Approved Architecture & Implementation Blueprint  
**Version:** 1.0  
**Target Path:** `dev/implementation-plan.md`  
**Reference Documents:** `dev/prd.md` & Google Stitch Export (`design-preference/stitch_stockroom_retail_inventory_manager/`)  

---

## 1. Project Overview & Executive Summary

**Stockroom** is a private, centralized, cloud-backed inventory management web application engineered for the owner-operator of a boutique retail gift and home décor shop. The store stocks diverse decorative goods—brass god idols, ceramic showpieces, aroma diffusers, handcrafted lamps, scented candles, and novelty gift accessories.

The application serves as the shop owner’s digital backroom, prioritizing:
1. **Visual Recognition:** Immediate product identification via prominent, responsive photography.
2. **Precision Ledger:** Accurate stock unit tracking, live stock status indicators, and full audit logs.
3. **Dual-Price Architecture:** Distinct separation between wholesale cost prices and retail customer selling prices in Indian Rupees (₹).
4. **Speed & Frictionless UX:** Instant client-side and server-side search, debounced filtering, multi-column sorting, and 1-click modal stock adjustments.
5. **Private, Single-Tenant Security:** Restrictive JWT-based authentication delivered over HTTP-only cookies, with initial admin credential generation via seed scripts.

---

## 2. PRD & Design Reference Synthesis

### 2.1 PRD Core Specifications Synthesis
- **Scope Boundary:** Version 1 strictly delivers inventory management, image asset pipelines, catalog CRUD, category administration, real-time stock adjustments, and dashboard valuations. Point-of-Sale (POS), cash billing, barcode generation, customer management, GST tax invoicing, and multi-user access are strictly deferred to future versions.
- **Data Integrity:** Stock quantity updates must occur through atomic database operations (`$inc` / `$set`) and record an immutable transaction log (`StockTransactions`). Negative stock levels are rejected at the API layer.
- **Asset Integrity:** Image binary is never stored in MongoDB. Cloudinary handles all media hosting with strict lifecycle management: upload new image $\rightarrow$ save MongoDB reference $\rightarrow$ delete legacy Cloudinary asset.

### 2.2 Google Stitch Design System Synthesis
The Google Stitch export was fully inspected in `design-preference/stitch_stockroom_retail_inventory_manager/`:
- **Aesthetic Direction:** Linear- and Stripe-inspired utilitarian workspace. Highly dense, crisp baseline alignment, subtle 1px hairline dividers, and minimal elevation.
- **Color Tokens:**
  - `primary`: `#064028` / `#24583E` (Accent & CTA), Hover: `#2E6F4E`, Pressed: `#1E4632`
  - `surface` (Canvas): `#F9FAF5` / `#FBFBFA`, `surface-container-lowest` (Cards/Tables): `#FFFFFF`
  - `surface-container-high` (Recessed/Toolbars): `#E8E9E4` / `#F7F7F6`
  - `outline` / `outline-variant` (Hairline Dividers): `#717972` / `#E9E9E7`
  - `on-surface` (Primary Text): `#1A1C19` / `#1C1D1B`, Secondary: `#414943`, Muted: `#737571`
  - `status-in-stock`: Soft Green (`#EBF3EE` bg, `#24583E` text, `#D8E8DE` border)
  - `status-low-stock`: Warm Amber (`#FDF4E7` bg, `#C27803` text)
  - `status-out-of-stock`: Muted Crimson (`#FDECE9` bg, `#D33B27` text)
- **Typography & Numerical Integrity:** Inter font family with OpenType `tnum` (tabular numerals) enforced on all stock units, prices (₹), and SKU counts to eliminate layout shifting.
- **Geometry & Spacing:** 4px control radius (`rounded`), 8px card/table radius (`rounded-lg`), 12px modal radius (`rounded-xl`), 9999px status badges (`rounded-full`). Fixed 240px utility left sidebar, 440px/560px slide-over inspection drawers, and compact table rows (36px/44px).

---

## 3. Technology Architecture

```mermaid
flowchart TD
    subgraph Client["Frontend Client (React + Vite)"]
        UI["Tailwind CSS UI (Stitch System)"]
        Router["React Router (Auth Guards)"]
        State["React Context & Axios Interceptors"]
        Charts["Recharts Visualizations"]
    end

    subgraph Server["Backend Application Server (Node.js + Express)"]
        AuthMiddleware["JWT Cookie Auth Middleware"]
        UploadHandler["Multer (Memory Storage)"]
        Controllers["Controllers (Products, Stock, Categories, Dashboard)"]
        Validators["Input Validation & Sanitization"]
    end

    subgraph Cloud["Managed Cloud Infrastructure"]
        Atlas[("MongoDB Atlas Database\n(Mongoose ODM)")]
        Cloudinary["Cloudinary CDN\n(Image Hosting & Optimization)"]
    end

    UI --> Router
    Router --> State
    State -- "HTTPS / JSON (withCredentials: true)" --> AuthMiddleware
    AuthMiddleware --> Validators
    UploadHandler -- "Stream Upload Buffer" --> Cloudinary
    Validators --> Controllers
    Controllers --> Atlas
    Cloudinary -- "Secure URL & Public ID" --> Controllers
```

### 3.1 Client-Server Communication
- **Protocol:** RESTful HTTPS API over JSON.
- **Transport & Interceptors:** Axios instance configured with `baseURL: '/api'` and `withCredentials: true`. A global response interceptor intercepts `401 Unauthorized` responses and automatically routes the client to `/login` while wiping client session state.
- **CORS Configuration:** Express server configured with `cors({ origin: process.env.CLIENT_URL, credentials: true })`.

### 3.2 Authentication & Session Flow
- **Pattern:** Stateless JSON Web Token (JWT) transmitted inside an `HTTP-only`, `Secure` (in production), `SameSite=Lax` cookie.
- **Payload:** User ID (`userId`), username, and issue/expiration timestamps (7-day validity).
- **Protection:** Server-side `verifyToken` middleware extracts cookie, validates JWT signature, and attaches user document to `req.user`.

### 3.3 Database Access (Mongoose & Atlas)
- Single persistent connection established upon Express startup using connection pooling (`maxPoolSize: 10`).
- Schema validation guarantees type safety, non-negative integers for quantities, and non-negative numbers for prices.
- Compound and text indexes support fast queries for catalog searches, category filters, and audit lookups.

### 3.4 Image Upload Architecture
- Multer middleware configured with `memoryStorage()` (files buffered in RAM up to 5MB, avoiding server disk writes).
- File stream piped directly into Cloudinary using `cloudinary.uploader.upload_stream` with folder path `stockroom/products`.
- The returned secure URL and public asset ID are stored in MongoDB.

---

## 4. Proposed Project Structure

```
Stockroom/
├── client/                               # Frontend Single Page Application (SPA)
│   ├── public/                           # Static assets, favicon, brand SVGs
│   ├── src/
│   │   ├── assets/                       # Local icons, placeholder illustrations
│   │   ├── components/                   # Modular UI Components
│   │   │   ├── common/                   # Core atomic design elements
│   │   │   │   ├── Button.jsx            # Primary, secondary, ghost, destructive buttons
│   │   │   │   ├── Input.jsx             # Text, number, search inputs with icons
│   │   │   │   ├── Select.jsx            # Custom themed select dropdowns
│   │   │   │   ├── Badge.jsx             # Stock status pills (In Stock, Low, Out)
│   │   │   │   ├── Card.jsx              # Elevated surface container
│   │   │   │   ├── Modal.jsx             # Accessible modal backdrop with focus trap
│   │   │   │   ├── Drawer.jsx            # Slide-over inspection sheet (440px/560px)
│   │   │   │   ├── Table.jsx             # Dense data table with sorting headers
│   │   │   │   ├── Skeleton.jsx          # Pulse loading placeholders
│   │   │   │   └── Toast.jsx             # Notification toasts (success/error/warning)
│   │   │   ├── layout/                   # Structural layout chrome
│   │   │   │   ├── AppLayout.jsx         # Sidebar + Topbar + Content canvas wrapper
│   │   │   │   ├── Sidebar.jsx           # Fixed 240px utility navigation
│   │   │   │   ├── Topbar.jsx            # Breadcrumb, global search (⌘K), quick actions
│   │   │   │   └── ProtectedRoute.jsx    # Client-side route authentication guard
│   │   │   ├── dashboard/                # Overview widgets
│   │   │   │   ├── StatCard.jsx          # KPI metric cards with tabular numbers
│   │   │   │   ├── InventoryChart.jsx    # Category distribution bar/donut chart
│   │   │   │   └── RecentActivity.jsx    # Recent product additions & updates
│   │   │   ├── products/                 # Product catalog views
│   │   │   │   ├── ProductTable.jsx      # High-density product rows (36px/44px)
│   │   │   │   ├── ProductGrid.jsx       # Visual image cards (1:1 aspect ratio)
│   │   │   │   ├── ProductCard.jsx       # Single grid card with hover action bar
│   │   │   │   ├── ProductFilters.jsx    # Search bar, category & status dropdowns
│   │   │   │   ├── AddProductModal.jsx   # Create product multi-part form
│   │   │   │   ├── EditProductModal.jsx  # Modify product metadata & photo
│   │   │   │   ├── ProductDetailDrawer.jsx # 360° product view with valuation & audit log
│   │   │   │   └── StockAdjustModal.jsx  # Instant stock increment/decrement/set modal
│   │   │   └── categories/               # Category management
│   │   │       ├── CategoryList.jsx      # Category table with product counters
│   │   │       └── CategoryModal.jsx     # Add/Edit category dialog
│   │   ├── context/                      # React Context providers
│   │   │   ├── AuthContext.jsx           # User authentication state & session checks
│   │   │   └── ToastContext.jsx          # Global notification dispatcher
│   │   ├── hooks/                        # Custom reusable hooks
│   │   │   ├── useDebounce.js            # Debounce input for rapid search typing
│   │   │   └── useKeyboardShortcut.js    # Global shortcut listener (e.g. ⌘K, Esc)
│   │   ├── pages/                        # Page View Controllers
│   │   │   ├── LoginPage.jsx             # Clean, minimal owner login screen
│   │   │   ├── DashboardPage.jsx         # Executive overview & KPIs
│   │   │   ├── ProductsPage.jsx          # Primary inventory catalog workspace
│   │   │   ├── CategoriesPage.jsx        # Category management & product counts
│   │   │   ├── LowStockPage.jsx          # Dedicated replenishment & reorder view
│   │   │   ├── SettingsPage.jsx          # Store profile, thresholds, and password
│   │   │   └── NotFoundPage.jsx          # 404 error page
│   │   ├── services/                     # API communication clients
│   │   │   ├── api.js                    # Base Axios instance with interceptors
│   │   │   ├── authService.js            # Auth API calls (login, logout, getMe)
│   │   │   ├── productService.js         # Product CRUD & stock adjustment calls
│   │   │   ├── categoryService.js        # Category CRUD calls
│   │   │   └── dashboardService.js       # Metrics & aggregation calls
│   │   ├── utils/                        # Formatting & calculation utilities
│   │   │   ├── currency.js               # INR (₹) number formatting with commas
│   │   │   └── date.js                   # Date and relative timestamp formatting
│   │   ├── App.jsx                       # Route tree declarations
│   │   ├── index.css                     # Tailwind directives & typography overrides
│   │   └── main.jsx                      # Vite entry root
│   ├── index.html                        # HTML template with Inter font import
│   ├── tailwind.config.js                # Custom Stitch color tokens & radii
│   ├── vite.config.js                    # Vite bundler configuration & proxy
│   └── package.json
│
├── server/                               # Backend REST API Server (Node/Express)
│   ├── config/                           # Environment & connection configurations
│   │   ├── db.js                         # MongoDB Atlas Mongoose connection
│   │   └── cloudinary.js                 # Cloudinary SDK credentials setup
│   ├── controllers/                      # Request handlers & business logic
│   │   ├── authController.js             # Login, logout, session verification
│   │   ├── productController.js          # Product CRUD, pagination, filtering
│   │   ├── stockController.js            # Stock adjustments & transaction logging
│   │   ├── categoryController.js         # Category CRUD & safety constraints
│   │   └── dashboardController.js        # Aggregation pipelines for metrics
│   ├── middleware/                       # Express request interceptors
│   │   ├── authMiddleware.js             # JWT verification from HTTP-only cookie
│   │   ├── uploadMiddleware.js           # Multer memory storage configuration
│   │   └── errorMiddleware.js            # Centralized API error handling
│   ├── models/                           # Mongoose Schemas & Models
│   │   ├── User.js                       # Admin user credentials & timestamps
│   │   ├── Product.js                    # Product catalog metadata & indexes
│   │   ├── Category.js                   # Category taxonomy
│   │   └── StockTransaction.js           # Immutable stock change audit ledger
│   ├── routes/                           # API Route Definitions
│   │   ├── authRoutes.js                 # /api/auth/*
│   │   ├── productRoutes.js              # /api/products/*
│   │   ├── categoryRoutes.js             # /api/categories/*
│   │   └── dashboardRoutes.js            # /api/dashboard/*
│   ├── scripts/                          # Administrative automation scripts
│   │   └── seedAdmin.js                  # Script to initialize primary shop owner account
│   ├── utils/                            # Helper utilities
│   │   ├── token.js                      # JWT signing & cookie generator
│   │   └── validator.js                  # Request body sanitizers
│   ├── app.js                            # Express app assembly & middleware pipeline
│   ├── server.js                         # Server listener entry point
│   ├── .env.example                      # Environment variables reference template
│   └── package.json
│
├── dev/                                  # Development Documentation
│   ├── prd.md                            # Comprehensive Product Requirements Document
│   └── implementation-plan.md            # This Master Technical Implementation Plan
├── design-preference/                    # Google Stitch Design Export & Reference Assets
│   └── stitch_stockroom_retail_inventory_manager/
├── .gitignore                            # Root gitignore (node_modules, .env, builds)
└── README.md                             # Repository setup & execution guide
```

---

## 5. Database Architecture & Implementation Roadmap

### 5.1 Collection Schemas

```mermaid
erDiagram
    User {
        ObjectId _id PK
        string username
        string email UK
        string passwordHash
        date createdAt
        date updatedAt
    }

    Category {
        ObjectId _id PK
        string name UK
        string description
        date createdAt
        date updatedAt
    }

    Product {
        ObjectId _id PK
        string name
        string category FK
        string sku UK "sparse"
        int quantity
        number costPrice
        number sellingPrice
        int lowStockThreshold
        string description
        string imageUrl
        string imagePublicId
        date createdAt
        date updatedAt
    }

    StockTransaction {
        ObjectId _id PK
        ObjectId productId FK
        int changeAmount
        int previousQuantity
        int newQuantity
        string transactionType
        string reason
        date createdAt
    }

    Category ||--o{ Product : classifies
    Product ||--o{ StockTransaction : tracks
```

### 5.2 Mongoose Schema Definitions

#### 1. `User` Schema
```javascript
{
  username: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true }
}, { timestamps: true }
```

#### 2. `Category` Schema
```javascript
{
  name: { type: String, required: true, unique: true, trim: true },
  description: { type: String, trim: true, default: '' }
}, { timestamps: true }
```

#### 3. `Product` Schema
```javascript
{
  name: { type: String, required: true, trim: true, index: true },
  category: { type: String, required: true, trim: true, index: true },
  sku: { type: String, trim: true, sparse: true, unique: true },
  quantity: { type: Number, required: true, default: 0, min: 0 },
  costPrice: { type: Number, required: true, min: 0 },
  sellingPrice: { type: Number, required: true, min: 0 },
  lowStockThreshold: { type: Number, default: 5, min: 1 },
  description: { type: String, trim: true, default: '' },
  imageUrl: { type: String, default: null },
  imagePublicId: { type: String, default: null }
}, { timestamps: true }
```

#### 4. `StockTransaction` Schema
```javascript
{
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  changeAmount: { type: Number, required: true },
  previousQuantity: { type: Number, required: true, min: 0 },
  newQuantity: { type: Number, required: true, min: 0 },
  transactionType: { 
    type: String, 
    enum: ['STOCK_ADDED', 'STOCK_REMOVED', 'MANUAL_ADJUSTMENT'], 
    required: true 
  },
  reason: { type: String, trim: true, default: '' }
}, { timestamps: { createdAt: true, updatedAt: false } }
```

### 5.3 Database Indexing Plan
1. **Compound Search Index:** `Product.index({ name: 'text', sku: 'text' })` to support ultra-fast fuzzy text queries.
2. **Category & Status Index:** `Product.index({ category: 1, quantity: 1 })` for combined dropdown filtering.
3. **Audit Ordering Index:** `StockTransaction.index({ productId: 1, createdAt: -1 })` to load the 10 most recent transactions instantaneously in the Product Details drawer.

---

## 6. REST API Implementation Roadmap

Base URL prefix: `/api`

| Endpoint | Method | Purpose | Auth | Request Body / Query Params | Success Response |
|---|---|---|---|---|---|
| `/auth/login` | `POST` | Authenticate owner & set cookie | Public | `{ email, password }` | `200` + `{ user: { id, email, username } }` |
| `/auth/logout` | `POST` | Clear JWT session cookie | Private | None | `200` + `{ message: "Logged out" }` |
| `/auth/me` | `GET` | Return current authenticated user | Private | None | `200` + `{ user: { id, email, username } }` |
| `/products` | `GET` | Paginated product list with filters | Private | `?page=1&limit=20&search=&category=&status=&sort=` | `200` + `{ products: [], total, totalPages, page }` |
| `/products/:id` | `GET` | Single product details with valuation | Private | None | `200` + `{ product: {}, valuation: {} }` |
| `/products` | `POST` | Create new product + image | Private | `multipart/form-data` (fields + `image`) | `201` + `{ product: {} }` |
| `/products/:id` | `PUT` | Update product details + image | Private | `multipart/form-data` (fields + optional `image`) | `200` + `{ product: {} }` |
| `/products/:id` | `DELETE`| Remove product & delete Cloudinary asset | Private | None | `200` + `{ message: "Product deleted" }` |
| `/products/:id/stock` | `PATCH` | Adjust stock quantity | Private | `{ type: "ADD"\|"REMOVE"\|"SET", amount, reason }` | `200` + `{ product: {}, transaction: {} }` |
| `/products/:id/stock-history` | `GET` | Retrieve transaction audit history | Private | `?limit=10` | `200` + `{ history: [] }` |
| `/categories` | `GET` | List categories with product counts | Private | None | `200` + `{ categories: [] }` |
| `/categories` | `POST` | Create new category | Private | `{ name, description }` | `201` + `{ category: {} }` |
| `/categories/:id` | `PUT` | Update category name/description | Private | `{ name, description }` | `200` + `{ category: {} }` |
| `/categories/:id` | `DELETE`| Safe category deletion | Private | None | `200` or `400` if products attached |
| `/dashboard/stats` | `GET` | Overall inventory KPIs & valuation | Private | None | `200` + `{ totalProducts, totalUnits, costValue, sellingValue, lowStock, outOfStock }` |
| `/dashboard/recent` | `GET` | Recently added and updated items | Private | None | `200` + `{ recentAdded: [], recentUpdated: [] }` |
| `/dashboard/low-stock` | `GET` | Critical replenishments list | Private | None | `200` + `{ items: [] }` |

---

## 7. Frontend Screen Mapping & Component Architecture

Every screen from the Google Stitch reference (`overview_dashboard` and `products_table_view`) is mapped directly to modular React components:

```mermaid
flowchart TD
    AppLayout["AppLayout Chrome"]
    Sidebar["Utility Sidebar (240px)"]
    Topbar["Topbar (Breadcrumbs, Search ⌘K, Actions)"]
    
    AppLayout --> Sidebar
    AppLayout --> Topbar
    AppLayout --> RouteView["Active Routed Page View"]
    
    RouteView --> DashboardPage["DashboardPage (/overview)"]
    RouteView --> ProductsPage["ProductsPage (/products)"]
    RouteView --> LowStockPage["LowStockPage (/low-stock)"]
    RouteView --> CategoriesPage["CategoriesPage (/categories)"]
    RouteView --> SettingsPage["SettingsPage (/settings)"]

    DashboardPage --> StatCards["4x KPI Metric Cards"]
    DashboardPage --> RechartsComp["Inventory Distribution Chart"]
    DashboardPage --> RecentFeed["Recent Activity Ledger"]

    ProductsPage --> FilterBar["Filter & Search Toolbar"]
    ProductsPage --> TableView["ProductTable (36px/44px Rows)"]
    ProductsPage --> GridView["ProductGrid (1:1 Ratio Cards)"]
    ProductsPage --> AddModal["AddProductModal (Multipart)"]
    ProductsPage --> DetailDrawer["ProductDetailDrawer (Slide-over)"]
    ProductsPage --> StockModal["StockAdjustModal (+/-/=)"]
```

### 7.1 Reusable UI Component System
- `Button.jsx`: Handles primary green (`#24583E`), secondary outline, ghost, and destructive states with built-in spinner support.
- `Badge.jsx`: Implements the Stitch status pills:
  - *In Stock:* `#EBF3EE` background, `#24583E` text, `#D8E8DE` border.
  - *Low Stock:* `#FDF4E7` background, `#C27803` text.
  - *Out of Stock:* `#FDECE9` background, `#D33B27` text.
- `Drawer.jsx`: Right-aligned 440px (or 560px) panel with smooth CSS slide translation and backdrop scrim.
- `Modal.jsx`: Centered 12px rounded container with accessible `Esc` key dismissal and focus trap.

---

## 8. Data Flow Diagrams

### 8.1 Add Product Flow (With Cloudinary & MongoDB)

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Shop Owner
    participant Form as React AddProductModal
    participant API as Express /api/products
    participant Multer as Multer Memory Storage
    participant Cloud as Cloudinary CDN
    participant DB as MongoDB Atlas

    Owner->>Form: Fills Name, Cat, Qty, Cost, Price & selects image
    Form->>Form: Validates fields locally
    Form->>API: POST multipart/form-data with JWT cookie
    API->>API: Verify JWT via authMiddleware
    API->>Multer: Process image stream in memory buffer
    Multer->>Cloud: Upload buffer to stockroom/products/
    Cloud-->>API: Returns { secure_url, public_id }
    API->>DB: Product.create({ ...fields, imageUrl, imagePublicId })
    DB-->>API: Saved Product document
    API-->>Form: 201 Created + JSON payload
    Form->>Owner: Closes modal, shows success toast & triggers catalog refresh
```

### 8.2 Stock Adjustment Flow (Atomic Audit Trail)

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Shop Owner
    participant Modal as StockAdjustModal
    participant API as Express /api/products/:id/stock
    participant DB as MongoDB Atlas

    Owner->>Modal: Selects (+/-/=), enters quantity & optional reason
    Modal->>API: PATCH { type: "ADD", amount: 5, reason: "Shipment" }
    API->>API: Verify JWT auth
    API->>DB: Fetch current product quantity
    alt Adjustment causes negative stock
        API-->>Modal: 400 Bad Request: "Stock cannot be negative"
        Modal->>Owner: Displays inline validation error
    else Adjustment is valid
        API->>DB: Atomic update: Product.findByIdAndUpdate with $inc/$set
        API->>DB: StockTransaction.create({ productId, changeAmount, ... })
        DB-->>API: Updated Product & Transaction
        API-->>Modal: 200 OK + Updated Product
        Modal->>Owner: Closes modal, triggers optimistic state refresh & toast
    end
```

---

## 9. Development Phases (Sequential Execution Plan)

### Phase 0 — Project Analysis & Architecture (Done)
- **Objective:** Analyze PRD, inspect Stitch design system, lock technical decisions, and document implementation roadmap.
- **Outcome:** `dev/implementation-plan.md` created as single source of architectural truth.

---

### Phase 1 — Environment & Project Setup
- **Objective:** Initialize client, server, and repository structure without application code.
- **Tasks:**
  1. Initialize Git repository with proper `.gitignore` (ignoring `node_modules`, `.env`, `dist`).
  2. Create `client` directory via `npm create vite@latest client -- --template react`.
  3. Create `server` directory and run `npm init -y`.
  4. Install server core dependencies: `express`, `mongoose`, `dotenv`, `cors`, `cookie-parser`, `jsonwebtoken`, `bcryptjs`, `multer`, `cloudinary`.
  5. Install server dev dependencies: `nodemon`.
  6. Install client dependencies: `tailwindcss`, `postcss`, `autoprefixer`, `react-router-dom`, `axios`, `lucide-react`, `recharts`.
  7. Configure `client/vite.config.js` with local API proxy (`/api` $\rightarrow$ `http://localhost:5000`).
  8. Create `.env.example` templates in both `client` and `server`.
- **Files Created:** Root `.gitignore`, `client/package.json`, `server/package.json`, `.env.example`.
- **Verification:** Both `npm run dev` in client and `npm run dev` in server start clean without errors.

---

### Phase 2 — UI Foundation & Stitch Design System
- **Objective:** Configure Tailwind tokens and build core reusable atomic components matching Stitch specs.
- **Tasks:**
  1. Configure `client/tailwind.config.js` with exact Stitch color palette (`primary`: `#064028`, `primary-container`: `#24583E`, `surface`: `#F9FAF5`, etc.) and Inter typography.
  2. Import Inter font with `tnum` configuration in `client/src/index.css`.
  3. Build `Button.jsx`, `Input.jsx`, `Select.jsx`, `Badge.jsx`, `Card.jsx`, `Modal.jsx`, `Drawer.jsx`, `Skeleton.jsx`.
  4. Build `ToastContext.jsx` and `Toast.jsx` for global notification banners.
- **Verification:** Story/test preview page renders all buttons, badges (In Stock, Low Stock, Out of Stock), and modal dialogs with pixel-accurate Stitch styling.

---

### Phase 3 — Frontend Navigation & Layout Scaffolding
- **Objective:** Construct responsive application frame and dummy page routes.
- **Tasks:**
  1. Build `Sidebar.jsx`: 240px utility navigation with brand icon, navigation links (`Overview`, `Products`, `Categories`, `Low Stock`, `Settings`), active state pill, and owner profile card.
  2. Build `Topbar.jsx`: Breadcrumb trail, global search input with `⌘K` badge, notification trigger, and `+ Add Product` quick button.
  3. Build `AppLayout.jsx` wrapping Sidebar and Topbar around React Router's `<Outlet />`.
  4. Setup `App.jsx` with routes: `/`, `/overview`, `/products`, `/categories`, `/low-stock`, `/settings`, `/login`.
- **Verification:** Clicking sidebar items smoothly updates the route without page reloads; mobile menu toggles appropriately.

---

### Phase 4 — Backend Foundation & Express Architecture
- **Objective:** Establish Express server, middleware stack, and MongoDB Atlas connectivity.
- **Tasks:**
  1. Configure `server/config/db.js` using Mongoose with event listeners for `connected`, `error`, `disconnected`.
  2. Setup `server/app.js` with `cors`, `express.json()`, `cookieParser()`, and request logging.
  3. Implement centralized `errorMiddleware.js` handling Mongoose validation errors, CastErrors, and 500 crashes.
  4. Implement `/api/health` endpoint returning server uptime and database status.
- **Verification:** `curl http://localhost:5000/api/health` returns `200 OK` with database connected.

---

### Phase 5 — Database Models & Schemas
- **Objective:** Implement Mongoose schemas, type constraints, and indexes.
- **Tasks:**
  1. Implement `server/models/User.js`.
  2. Implement `server/models/Category.js` with unique name index.
  3. Implement `server/models/Product.js` with text search index and compound category/quantity index.
  4. Implement `server/models/StockTransaction.js` with product reference and descending timestamp index.
- **Verification:** Run a dry-run script connecting to MongoDB and validating schema validation checks (e.g. negative prices or quantities are rejected).

---

### Phase 6 — Authentication & Session Management
- **Objective:** Deliver single-tenant owner login, session persistence, and route protection.
- **Tasks:**
  1. Write `server/scripts/seedAdmin.js` to create or update initial admin user with bcrypt password hash.
  2. Implement `authController.js` (`login`, `logout`, `getMe`) and token utility for HTTP-only cookie signing.
  3. Implement `server/middleware/authMiddleware.js` verifying JWT cookie on protected routes.
  4. Build `client/src/context/AuthContext.jsx` and `client/src/pages/LoginPage.jsx`.
  5. Wrap private frontend routes in `ProtectedRoute.jsx`.
- **Verification:** Attempting to view `/overview` while unauthenticated redirects to `/login`. Logging in with seed credentials establishes session; refreshing page preserves login.

---

### Phase 7 — Category Management
- **Objective:** End-to-end CRUD for merchandise categories with safety deletion rules.
- **Tasks:**
  1. Implement `categoryController.js` (`getCategories`, `createCategory`, `updateCategory`, `deleteCategory`).
  2. In `deleteCategory`, check `Product.countDocuments({ category: categoryName })`; reject deletion if count $> 0$.
  3. Build `client/src/pages/CategoriesPage.jsx` displaying table of categories with product counts and Add/Edit modals.
- **Verification:** Categories can be created and renamed. Attempting to delete a category assigned to existing products displays a warning and blocks deletion.

---

### Phase 8 — Product Catalog & CRUD Management
- **Objective:** Core product management supporting pagination, search, category filters, and sorting.
- **Tasks:**
  1. Implement `productController.js` (`getProducts`, `getProductById`, `createProduct`, `updateProduct`, `deleteProduct`).
  2. Support query parameters: `search`, `category`, `status` (in-stock, low-stock, out-of-stock), `sort`, `page`, `limit`.
  3. Build `client/src/pages/ProductsPage.jsx` with Table View (`ProductTable.jsx`) and Grid View (`ProductGrid.jsx`).
  4. Build `ProductFilters.jsx` with 300ms debounced search and category/status dropdowns.
  5. Build `ProductDetailDrawer.jsx` showing full product data, prices, and stock indicators.
- **Verification:** Products render in both table and grid views. Typing into search updates the list within 300ms without flickering. Pagination correctly traverses records.

---

### Phase 9 — Product Image Upload & Cloudinary Pipeline
- **Objective:** Enable drag-and-drop image upload, preview, and safe asset cleanup via Cloudinary.
- **Tasks:**
  1. Configure `server/config/cloudinary.js` and `uploadMiddleware.js` with 5MB file ceiling and image MIME validation.
  2. Add image upload handling in `createProduct` and `updateProduct`.
  3. On image replacement or product deletion, invoke `cloudinary.uploader.destroy(oldPublicId)`.
  4. Build image upload dropzone with immediate preview and remove/replace actions in `AddProductModal.jsx` and `EditProductModal.jsx`.
- **Verification:** Uploading JPG/PNG attaches image cleanly; replacing photo deletes the previous asset on Cloudinary.

---

### Phase 10 — Stock Adjustments & Transaction Ledger
- **Objective:** Rapid quantity adjustments and immutable stock transaction logging.
- **Tasks:**
  1. Implement `stockController.js` (`adjustStock`, `getStockHistory`).
  2. Support adjustment actions: `ADD`, `REMOVE`, `SET`. Enforce atomic database operations and non-negative quantity validation.
  3. Record each change in `StockTransaction` with previous quantity, new quantity, and reason.
  4. Build `StockAdjustModal.jsx` featuring dynamic preview of the new stock count.
  5. Embed transaction history list inside `ProductDetailDrawer.jsx`.
- **Verification:** Adjusting stock from 10 to 15 records an `ADD` (+5) entry; trying to remove 20 units is blocked with a 400 error. History displays timestamps accurately.

---

### Phase 11 — Dashboard Overview & Inventory Calculations
- **Objective:** Real-time business intelligence metrics and charts on `/overview`.
- **Tasks:**
  1. Implement `dashboardController.js` using MongoDB aggregation pipeline to compute:
     - Total Unique Products
     - Total Stock Units
     - Inventory Cost Value ($\sum \text{qty} \times \text{costPrice}$)
     - Estimated Selling Value ($\sum \text{qty} \times \text{sellingPrice}$)
     - Potential Margin
     - Low Stock & Out of Stock counts
  2. Build `StatCard.jsx` displaying tabular numbers with currency formatting (₹).
  3. Build `InventoryChart.jsx` using Recharts for stock breakdown by category.
  4. Build recent activity feeds for new additions and recent updates.
- **Verification:** Dashboard metric cards match actual database calculations; charts render responsive SVG layouts.

---

### Phase 12 — Dedicated Low Stock Page
- **Objective:** Dedicated replenishment workflow for items below threshold.
- **Tasks:**
  1. Build `client/src/pages/LowStockPage.jsx` querying `/api/products?status=low-stock`.
  2. Provide prominent visual split between depleted items (0 units) and low stock items.
  3. Add 1-click `Update Stock` action button on each row opening `StockAdjustModal.jsx`.
- **Verification:** All products with quantity $\le$ threshold appear here; restocking an item immediately removes it from the low-stock alert list.

---

### Phase 13 — Settings & Store Configuration
- **Objective:** Configuration screen for store profile and admin credentials.
- **Tasks:**
  1. Build `client/src/pages/SettingsPage.jsx`.
  2. Settings tabs: Shop Profile (name, address), Preferences (default threshold, currency ₹), Account (change password).
  3. Implement backend `/api/auth/password` endpoint with bcrypt verification.
- **Verification:** Owner can update store preferences and successfully change the administrative password.

---

### Phase 14 — Verification, Stress Testing & Polish
- **Objective:** Cross-browser verification, responsive testing, and Stitch UI alignment.
- **Tasks:**
  1. Test responsive layouts on Desktop (1920x1080), Laptop (1366x768), Tablet (768x1024), and Mobile (375x812).
  2. Verify all keyboard shortcuts (`⌘K` or `Ctrl+K` for search, `Esc` to close drawers/modals).
  3. Audit empty states (e.g. no products found, empty categories).
  4. Audit loading skeletons during slow network throttling.
- **Verification:** No UI layout shifts, clean console output with zero errors, 100% adherence to Stitch design specs.

---

### Phase 15 — Production Deployment
- **Objective:** Production rollout on cloud infrastructure with secure environment configuration.
- **Tasks:**
  1. Configure production build script: `npm run build` in client producing optimized static bundle.
  2. Serve client bundle statically from Express or deploy frontend to Vercel/Render.
  3. Whitelist production IP in MongoDB Atlas Network Access.
  4. Configure production environment variables (`NODE_ENV=production`, `JWT_SECRET`, `MONGO_URI`, Cloudinary keys).
  5. Execute seed script on production database to create initial shop owner account.
- **Verification:** Live production URL loads over HTTPS; owner can log in, upload photos, and update inventory seamlessly.

---

## 10. Risk Analysis & Technical Mitigations

| Risk / Failure Mode | Likelihood | Impact | Practical Mitigation Strategy |
|---|---|---|---|
| **Cloudinary Upload Failure** | Medium | High | Wrap upload in `try/catch`. If Cloudinary upload fails, reject request immediately before touching MongoDB; return clean user message and preserve form inputs. |
| **Negative Stock via Race Condition** | Low | High | Use atomic MongoDB operations (`$inc`) with query condition `{ quantity: { $gte: decrementAmount } }`. Reject with HTTP 400 if condition is not met. |
| **Orphaned Images on Cloudinary** | Medium | Low | Execute `cloudinary.uploader.destroy()` in background upon successful database record deletion; log failures to an audit log. |
| **Expired Session Mid-Operation** | Medium | Medium | Axios response interceptor intercepts `401 Unauthorized`, saves unsaved form data to `sessionStorage`, and routes to `/login` with return URL. |
| **Accidental Product Deletion** | Low | High | Enforce a two-step confirmation modal requiring explicit confirmation before calling `DELETE /api/products/:id`. |
| **Large Catalog Slowdown** | Medium | Medium | Mandatory server-side pagination (default 20 items); text indexes on `name` and `sku` prevent full collection scans. |

---

## 11. Implementation Priorities

- **P0 (Mandatory Core MVP):**
  - Project scaffolding (Vite, React, Express, Mongoose).
  - Single-tenant owner authentication & HTTP-only cookies.
  - MongoDB Atlas connection and schema validations.
  - Product CRUD with dual pricing (Cost & Selling Price).
  - Cloudinary image upload, preview, and cleanup.
  - Category management with deletion referential integrity.
  - Stock adjustment modal (+/-/=) with negative count prevention.
  - Overview Dashboard with live calculated metrics and cards.
  - Search and category/status filtering.
- **P1 (Operational Polish):**
  - Stock transaction history audit log in Product Details drawer.
  - Dedicated Low Stock workbench screen.
  - Recharts category inventory distribution charts.
  - Settings page (shop name, default threshold, change password).
  - Table vs. Grid view switcher with session memory.
  - Global `⌘K` search shortcut and `Esc` drawer dismissal.
- **P2 (Future Enhancements):**
  - Bulk CSV/Excel product export & import.
  - Mobile camera barcode & QR scanner.
  - Supplier directory and purchase orders.

---

## 12. Recommended First Implementation Task

When implementation commences, the recommended first task is **Phase 1: Environment and Project Setup**:
1. Initialize the monorepo root structure (`client/`, `server/`, `dev/`).
2. Scaffold `client` using Vite + React and configure Tailwind with the Stitch color palette.
3. Scaffold `server` with Express and initialize `package.json` with required dependencies.
4. Setup `.env.example` templates for MongoDB Atlas and Cloudinary.
