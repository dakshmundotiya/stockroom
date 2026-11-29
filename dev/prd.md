# Product Requirements Document (PRD): Stockroom

**Document Status:** Final Draft  
**Version:** 1.0  
**Target Release:** MVP (Phase 1–9)  
**Author:** Stockroom Product & Engineering Team  
**Last Updated:** 2026-11-29  

---

## 1. Product Overview

**Stockroom** is a private, centralized inventory management web application tailored specifically for a small retail gift and home décor shop.

### 1.1 Purpose
The purpose of the application is to completely digitize the shop's physical inventory, enabling the shop owner to manage every product lifecycle event—from acquisition to stock adjustments and price updates—within a unified, high-speed digital system.

### 1.2 Core Capabilities for the Shop Owner
- **Inventory Visibility:** View all products available in the shop with instant status indicators.
- **Accurate Stock Levels:** Track the exact unit quantity of every product in real time.
- **Visual Product Identification:** Quickly recognize products via high-resolution photographs without relying solely on SKU or product names.
- **Dual-Pricing Model:** Maintain, track, and update both cost prices and selling prices independently.
- **Product Lifecycle Management:** Add new items, edit existing product metadata, and archive/delete obsolete stock.
- **Rapid Stock Adjustments:** Increase or decrease inventory effortlessly (e.g., shipments received, damaged items, manual counts).
- **Fast Search & Discovery:** Locate items in seconds via instant search, category filters, and status filters.
- **Stock Health Monitoring:** Proactively identify low-stock items and out-of-stock products to prevent lost sales.
- **Valuation Insights:** Understand overall inventory valuation (total cost asset value vs. estimated retail value).

### 1.3 Target Audience & Nature
- **Product Type:** Fully functional web application (not a marketing landing page or static dashboard).
- **Primary User:** Single shop owner / administrator.
- **Core Product Values:** Simplicity, speed, high operational accuracy, intuitive usability, and visual clarity.

---

## 2. Product Goals

| # | Goal | Description |
|---|---|---|
| **G-01** | **Digital Inventory System** | Create an exhaustive, reliable digital record of all physical shop inventory items. |
| **G-02** | **Visual Recognition** | Store optimized product photographs to allow immediate visual identification on shelves. |
| **G-03** | **Precision Quantity Tracking** | Maintain accurate, real-time product quantities across all shop categories. |
| **G-04** | **Dual Price Architecture** | Separate cost price (wholesale/cost of goods) and selling price (retail) for margin calculation. |
| **G-05** | **Dynamic Price Updates** | Allow the owner to modify product prices at any time with immediate persistence. |
| **G-06** | **Frictionless Adjustments** | Enable quick stock increases, decreases, and manual adjustments in seconds. |
| **G-07** | **Search & Filter Efficiency** | Provide instant keyword search and multidimensional filtering across categories and statuses. |
| **G-08** | **Actionable Analytics** | Present a clean dashboard showing live inventory valuations, distributions, and alerts. |
| **G-09** | **Persistent Cloud Database** | Store all data securely and persistently in a hosted MongoDB Atlas cluster. |
| **G-10** | **Secure Device Access** | Deliver a secure, authenticated interface accessible from the owner’s laptop, tablet, or phone. |

---

## 3. Target User & Persona

### 3.1 Primary Persona: Shop Owner / Administrator
- **Background:** Retail shop owner managing a busy gift and home décor store. Has moderate technical literacy and values tools that save time without technical friction.
- **Operational Reality:** Operates on the shop floor and at a checkout counter; needs to verify shelf stock against system records quickly.
- **Managed Inventory Scale:** Hundreds to thousands of distinct SKUs, characterized by varied visual aesthetics, sizes, and artisan designs.

### 3.2 Key Inventory Item Profiles
- **Decorative Showpieces & Sculptures**
- **God Figures & Religious Idols**
- **Curated Gift Items & Novelties**
- **Aroma Diffusers & Essential Oils**
- **Lamps & Ambient Lighting**
- **Home Décor & Wall Art**
- **Vases & Tabletop Planters**
- **Candle Holders & Decorative Candles**
- **Fashion & Decorative Accessories**

### 3.3 Device Ergonomics
- **Primary Optimization:** Laptop / desktop screen (countertop workstation).
- **Secondary Optimization:** Tablet and mobile responsive layouts for stock checks directly in the stockroom or aisles.

---

## 4. Technology Stack

| Layer | Technology | Selection Rationale |
|---|---|---|
| **Frontend Framework** | **React.js (Vite)** | Modern, fast HMR build tool, declarative UI component model. |
| **Language** | **JavaScript (ES6+)** | Standardized, accessible, full-stack language continuity. |
| **Styling** | **Tailwind CSS** | Utility-first styling enabling a clean, custom design system without bloat. |
| **Client Routing** | **React Router (v6+)** | Declarative client-side routing with route-level authentication guards. |
| **HTTP Client** | **Axios** | Robust HTTP client supporting interceptors for credential/cookie management. |
| **Iconography** | **Lucide React** | Clean, minimalist, consistent icon system matching modern SaaS standards. |
| **Data Visualization**| **Recharts** | Composable, responsive SVG charts for inventory statistics and distribution. |
| **Backend Runtime** | **Node.js & Express.js** | Lightweight, scalable REST API architecture with rich middleware support. |
| **ODM / Modeling** | **Mongoose** | Schema-driven data validation, type enforcement, and query optimization. |
| **Database** | **MongoDB Atlas** | Hosted NoSQL document database suited for flexible product metadata and indexing. |
| **Asset Storage** | **Cloudinary** | Cloud CDN image optimization, transformation, and secure asset hosting. |
| **Authentication** | **JWT & bcrypt** | Industry-standard password hashing and secure token-based session management. |
| **Session Delivery** | **HTTP-Only Cookies** | Protection against XSS token leakage; secure cookie flags. |
| **Development Tools**| **Antigravity AI, Git/GitHub, Postman/Thunder Client, Google Stitch** | AI agent orchestration, version control, API testing, and UI design. |

*Note: The technology stack is locked. Any architectural modification requires strict technical justification.*

---

## 5. Design and UI/UX Requirements

### 5.1 Design Philosophy & Aesthetics
- **Inspiration:** Linear, Stripe Dashboard, modern Notion workspaces.
- **Tone:** Premium, quiet, professional, minimal, and utilitarian.
- **Avoid:** Neon color schemes, flashy animations, heavy gradients, excessive empty space, cluttered tables, and generic template tropes.

### 5.2 Color Palette

| Palette Role | Color Tone / Value | Usage |
|---|---|---|
| **Background** | Warm White / Light Neutral (`#FBFBFB` / `#F8F9FA`) | Canvas backdrop for application pages |
| **Main Surfaces** | Clean White (`#FFFFFF`) | Cards, tables, modals, flyout drawers |
| **Primary Text** | Charcoal / Deep Slate (`#1E293B` / `#0F172A`) | Headings, primary product names, active labels |
| **Secondary Text**| Muted Neutral Gray (`#64748B` / `#475569`) | Subtitles, helper text, timestamps, table headers |
| **Primary Accent**| Muted Forest Green (`#1E4D3A` / `#2D6A4F`) | Primary action buttons, active navigation markers |
| **Borders** | Soft Light Gray (`#E2E8F0` / `#E5E7EB`) | Subtle card outlines, table dividers, inputs |
| **In Stock** | Calm Green (`#15803D` / bg: `#DCFCE7`) | Safe quantity badges (> threshold) |
| **Low Stock** | Warm Amber (`#B45309` / bg: `#FEF3C7`) | Warning badges (1 to threshold) |
| **Out of Stock** | Muted Crimson (`#B91C1C` / bg: `#FEE2E2`) | Zero quantity alerts |

### 5.3 Typography & Surface Rules
- Clear hierarchical type scale with tight letter spacing for data tables.
- Consistent 6px to 8px border radiuses (`rounded-lg`) for a clean, tailored feel.
- Soft, ambient drop shadows (`shadow-sm`) strictly for elevation and floating modals.

### 5.4 Layout Architecture
- **Desktop:** Fixed or collapsible left sidebar, sticky top header bar with quick search and user profile, expansive main content canvas.
- **Tablet / Mobile:** Off-canvas responsive drawer navigation with overlay; touch-friendly target sizes (min 44px).
- **Navigation Items:**
  1. `Overview` (Icon: LayoutDashboard)
  2. `Products` (Icon: Package)
  3. `Categories` (Icon: Tags)
  4. `Low Stock` (Icon: AlertTriangle)
  5. `Settings` (Icon: Settings)
- **Footer Section (Sidebar Bottom):** Shop Owner Profile pill, Account info, and explicit `Logout` trigger.

---

## 6. Authentication & Access Control

### 6.1 Authentication Specifications
- **Private Access:** Strict authentication required; all product routes and administrative views are private.
- **No Public Registration:** Version 1 disallows public signup. The shop owner account is initialized via a secure database seed script or environment-based initialization.
- **Password Security:** Salted and hashed using `bcrypt` (work factor 10+). Plaintext passwords are never logged or stored.
- **Session Tokens:** Signed JWT containing user ID and expiration timestamp; transmitted via `HTTP-only`, `Secure`, `SameSite` cookies to prevent client script extraction.
- **Route Protection:**
  - Client-side React Router protection (redirects unauthenticated users to `/login`).
  - Server-side Express middleware verifying JWT validity before executing any `/api/*` controller.
- **Error Handling:** Clear, user-friendly login error messages without leaking whether username or password was the invalid factor.

---

## 7. Dashboard / Overview Page

The Overview page serves as the mission-control center displayed immediately after authentication.

### 7.1 Header Area
- **Title:** `Overview`
- **Subtitle:** `A quick overview of your shop inventory.`
- **Quick Action Triggers:**
  - `+ Add Product` (Opens Add Product modal/drawer)
  - `View Products` (Navigates directly to `/products`)

### 7.2 Metric Summary Cards

```
+---------------------+---------------------+---------------------+
| Total Products      | Total Stock Units   | Low Stock Items     |
| 1,248 items         | 8,420 units         | 14 products         |
+---------------------+---------------------+---------------------+
| Inventory Cost      | Est. Selling Value  | Out of Stock        |
| ₹1,420,500          | ₹2,840,000          | 3 products          |
+---------------------+---------------------+---------------------+
```

1. **Total Products:** Unique product documents stored in database.
2. **Total Stock Units:** Aggregated sum of all `quantity` values across all products.
3. **Inventory Cost Value:** Sum of $(\text{quantity} \times \text{costPrice})$ for all items.
4. **Estimated Selling Value:** Sum of $(\text{quantity} \times \text{sellingPrice})$ for all items.
5. **Low Stock Count:** Total products with $0 < \text{quantity} \le \text{lowStockThreshold}$.
6. **Out of Stock Count:** Total products with $\text{quantity} = 0$.

### 7.3 Data Visualizations & Feeds
- **Inventory & Category Distribution:** Recharts interactive bar/donut charts illustrating stock quantity and valuation distribution across product categories.
- **Recent Activity Feed:**
  - Recently added items (photo, name, date added, unit price).
  - Recently modified items (stock adjustments or price edits).
- **Immediate Attention Banner:** High-priority list of items at or near zero units with direct 1-click `Update Stock` shortcuts.

---

## 8. Product Management & CRUD

The application provides end-to-end CRUD capabilities for every inventory item.

```
       +--------------------------------------------------+
       |               Product Management                 |
       +--------------------------------------------------+
         |                |                 |          |
      [Create]         [Read]            [Update]   [Delete]
         |                |                 |          |
  - Image Upload   - Table & Grid      - Metadata   - Safe Confirm
  - Dual Pricing   - Search / Filter   - Pricing    - Cloudinary
  - SKU & Category - Detail Drawer     - Stock Adj.   Image Cleanup
```

### 8.1 Functional Operations
- **Create:** Add new items with multi-part data (form metadata + image file) validated against Mongoose schema.
- **Read:** Display lists, paginated sets, and detailed single-product views.
- **Update:** Edit all metadata, adjust prices, change thresholds, or swap product photography.
- **Delete:** Remove product with mandatory confirmation dialog; cleans up associated Cloudinary image asset and prevents orphaned records.

---

## 9. Product Data Model & Schema

### 9.1 Mongoose Schema Specification (`Product`)

| Field Name | Type | Constraints | Description |
|---|---|---|---|
| `_id` | ObjectId | Auto-generated | Primary document identifier |
| `name` | String | Required, Trimmed | Common name of the gift / décor item |
| `category` | String | Required, Trimmed, Indexed | Category reference/name |
| `sku` | String | Optional, Unique sparse index | Optional physical stock keeping unit |
| `quantity` | Number | Integer, Min: 0, Default: 0 | Current in-stock units |
| `costPrice` | Number | Required, Min: 0 | Wholesale / acquisition cost in INR |
| `sellingPrice` | Number | Required, Min: 0 | Marked customer retail price in INR |
| `lowStockThreshold` | Number | Integer, Min: 1, Default: 5 | Threshold triggering low-stock state |
| `description` | String | Optional, Trimmed | Dimensions, material, artisan details |
| `imageUrl` | String | Optional | Public HTTPS Cloudinary URL |
| `imagePublicId` | String | Optional | Cloudinary asset ID for lifecycle management |
| `createdAt` | Date | Auto-timestamp | Date record created |
| `updatedAt` | Date | Auto-timestamp | Date record last modified |

### 9.2 Validation Rules
- **SKU Flexibility:** SKU is explicitly non-mandatory. Many artisan, antique, or handcrafted showpieces do not have barcodes or SKUs.
- **Price Sanity:** Both `costPrice` and `sellingPrice` must be $\ge 0$. While not enforced strictly to allow promotional clearance, the UI warns if `sellingPrice < costPrice`.
- **Quantity Non-Negativity:** Quantity cannot drop below 0 under any circumstance.

---

## 10. Product Photo Management (Cloudinary)

Product photographs are essential for quick shelf recognition in a gift shop.

### 10.1 Image Specifications
- **Accepted Formats:** JPG, JPEG, PNG, WebP.
- **File Size Ceiling:** 5 MB maximum per image file.
- **Upload Channels:** Drag-and-drop zone and native file picker.
- **Client-Side Preview:** Immediate blob URL preview prior to upload submission.
- **Fallback State:** Clean SVG placeholder illustration when no image is uploaded.

### 10.2 Cloudinary Architecture & Safety
- **No Binary in DB:** Image binary files are never stored in MongoDB.
- **Credentials:** Cloudinary API Secret and API Key remain strictly server-side in `.env`.
- **Atomic Replacement Lifecycle:**
  1. User selects replacement image.
  2. New asset is uploaded to Cloudinary.
  3. Upon successful upload confirmation, MongoDB is updated with the new `imageUrl` and `imagePublicId`.
  4. The previous image asset is subsequently removed from Cloudinary via `cloudinary.uploader.destroy(oldPublicId)`.
  5. *Fail-safe rule:* Never delete the old Cloudinary asset before confirming that the new upload was successful.

---

## 11. Products Page (List, Search & Filters)

The Products Page is the main workspace for everyday operations.

### 11.1 Header & Control Toolbar
- **Page Title:** `Products`
- **Subtitle:** `Manage and track all products in your inventory.`
- **Primary CTA:** `+ Add Product` button.
- **View Toggle:** Segmented switch for Table View vs. Grid View (saved in session storage).

### 11.2 Search & Filters
- **Real-Time Search Bar:** Debounced search matching against `name`, `sku`, or `category`.
- **Category Filter Dropdown:** Filter by single category or `All Categories`.
- **Status Filter:**
  - `All Stock`
  - `In Stock` (Quantity > Threshold)
  - `Low Stock` (0 < Quantity $\le$ Threshold)
  - `Out of Stock` (Quantity = 0)
- **Sorting Options:**
  - Name (A to Z / Z to A)
  - Quantity (Lowest to Highest / Highest to Lowest)
  - Selling Price (Lowest to Highest / Highest to Lowest)
  - Recently Added / Recently Updated

### 11.3 Table View Structure

| Column | Content | Properties |
|---|---|---|
| **Thumbnail** | 44x44px rounded image thumbnail | Click to preview large |
| **Product Name** | Bold product title + category badge | Primary visual link |
| **SKU** | Monospace SKU tag or `—` | Muted style |
| **Category** | Category badge | Color-coded pill |
| **Quantity** | Unit count | High contrast |
| **Cost Price** | Formatted currency (₹) | Sensitive column |
| **Selling Price** | Formatted currency (₹) | Bold text |
| **Status** | Green / Amber / Red status pill | Icon + label |
| **Actions** | Quick action buttons | View Details, Edit, Stock (+/-), Delete |

### 11.4 Pagination
- Server-side cursor or offset pagination (e.g., 20, 50, 100 items per page).
- Fast page jump and previous/next controls to handle thousands of items smoothly.

---

## 12. Product Grid View

An image-forward layout optimized for visual identification.

### 12.1 Card Specifications
- **Image Canvas:** 1:1 or 4:3 aspect ratio, object-cover, crisp image presentation.
- **Card Content:**
  - Top Badge: Stock status (In Stock / Low Stock / Out of Stock).
  - Title: Product name (truncated to 2 lines maximum).
  - Secondary: Category tag and SKU.
  - Price & Units Row: Prominent selling price (₹) and available units.
  - Hover Action Toolbar: Quick stock adjustment button and edit trigger.
- **Responsive Columns:**
  - Desktop (>1280px): 4 columns
  - Laptop (1024px–1279px): 3 columns
  - Tablet (640px–1023px): 2 columns
  - Mobile (<640px): 1 or 2 columns based on viewport width

---

## 13. Add Product Workflow

Available via a slide-over drawer or modal dialog.

### 13.1 Form Sections
1. **Product Photograph:**
   - Drag-and-drop file upload target.
   - Interactive preview with `Replace` and `Remove` options.
2. **Basic Information:**
   - Product Name (Required, text input)
   - Category (Required, select dropdown with inline create option)
   - SKU (Optional, text input)
   - Description (Optional, multi-line textarea for dimensions/materials)
3. **Inventory Settings:**
   - Initial Quantity (Required, integer $\ge 0$)
   - Low Stock Threshold (Required, default: 5)
4. **Pricing:**
   - Cost Price (Required, currency input $\ge 0$)
   - Selling Price (Required, currency input $\ge 0$)

### 13.2 Submission Sequence
1. Client-side input validation and error highlighting.
2. Upload image to Cloudinary (via backend multipart endpoint).
3. Post payload to MongoDB via `/api/products`.
4. Receive updated product record.
5. Dismiss form, trigger success toast, and refresh products list without full-page reload.
6. Error handling: On failure, display server message and retain entered form fields.

---

## 14. Edit Product Workflow

- **Trigger:** Accessible from Table action menu, Grid card menu, or Product Details drawer.
- **State Initialization:** Pre-populates all existing product values and current image preview.
- **Modifiable Attributes:** Name, Category, SKU, Description, Cost Price, Selling Price, Low Stock Threshold, and Photo.
- **Preservation:** If no new image is uploaded, the existing Cloudinary asset is preserved.
- **Updates:** Submits updates via `PUT /api/products/:id` and triggers an optimistic or immediate UI state refresh.

---

## 15. Product Details Drawer

Clicking any product opens an interactive side drawer providing a 360-degree view.

### 15.1 Display Elements
- High-resolution, full-width product photograph with click-to-zoom.
- Product Name, Category badge, SKU, and full description.
- Stock Status banner with exact units remaining.
- Valuation Card:
  - Total Inventory Cost = $(\text{Quantity} \times \text{Cost Price})$
  - Estimated Selling Value = $(\text{Quantity} \times \text{Selling Price})$
  - Unrealized Profit Margin = $(\text{Selling Value} - \text{Cost Value})$
- Date Added and Last Modified timestamps.
- **Action Triggers:** `Update Stock`, `Edit Product`, `Delete Product`.
- **Integrated Audit Trail:** Scrollable history list of the last 10 stock adjustments for this item.

---

## 16. Stock Management & Adjustments

Accurate, rapid stock level updates without editing full product records.

### 16.1 Adjustment Modes

```
+-------------------------------------------------------+
|                 Stock Adjustment Modal                |
|                                                       |
|  Product: Brass Ganesha Idol 8-inch                   |
|  Current Stock: 12 units                              |
|                                                       |
|  Action Type:                                         |
|  [ (+) Add Stock ]  [ (-) Remove Stock ]  [ Set Exact ]|
|                                                       |
|  Quantity: [ 5 ]                                      |
|  Reason:   [ New shipment arrived / Invoice #402     ]|
|                                                       |
|  Resulting Quantity: 17 units                         |
|                                                       |
|             [ Cancel ]     [ Confirm Adjustment ]     |
+-------------------------------------------------------+
```

1. **Add Stock (+):** Increases current inventory (e.g., supplier shipment received).
2. **Remove Stock (-):** Decreases current inventory (e.g., store floor damage, unrecorded cash sale).
3. **Set Exact Quantity (=):** Overrides current count directly based on physical stock audit.

### 16.2 Safety & Backend Integrity
- **Non-Negativity Constraint:** Backend rejects any decrease operation that would result in a negative quantity ($\text{newQuantity} < 0$).
- **Atomic Operations:** Stock counts are updated using atomic MongoDB operations (`$inc` / `$set`) to prevent race conditions.
- **Mandatory Audit Logging:** Every stock change automatically writes a transaction document to `StockTransactions`.

---

## 17. Stock Status Indicators

Stock status is computed dynamically according to standard business rules:

| Status Name | Condition | Visual Indicator | Meaning / Action Required |
|---|---|---|---|
| **In Stock** | $\text{Quantity} > \text{lowStockThreshold}$ | Soft Green Pill | Healthy supply; no action required. |
| **Low Stock** | $0 < \text{Quantity} \le \text{lowStockThreshold}$ | Amber Pill | Below reorder point; reorder from artisan/vendor. |
| **Out of Stock** | $\text{Quantity} = 0$ | Muted Crimson Pill | Depleted stock; unavailable for store sales. |

*Default `lowStockThreshold` is 5 units, customizable per product.*

---

## 18. Stock Audit History & Transactions

A historical log tracking all inventory adjustments over time.

### 18.1 Data Schema (`StockTransaction`)
- `_id`: ObjectId
- `productId`: Reference to `Product` document (Indexed)
- `changeAmount`: Number (+/- units changed)
- `previousQuantity`: Number (Units before adjustment)
- `newQuantity`: Number (Units after adjustment)
- `transactionType`: Enum [`STOCK_ADDED`, `STOCK_REMOVED`, `MANUAL_ADJUSTMENT`]
- `reason`: String (e.g., "Supplier Shipment", "Damaged Item", "Physical Stock Check")
- `createdAt`: Date timestamp (Indexed)

---

## 19. Category Management

Provides organization for varied gift and décor merchandise.

### 19.1 Pre-seeded Default Categories
1. Showpieces & Sculptures
2. God Figures & Idols
3. Home Décor
4. Lamps & Lighting
5. Aroma & Fragrance
6. Curated Gift Items
7. Wall Art & Hangings
8. Vases & Planters
9. Candle Holders
10. Accessories & Other

### 19.2 Category Rules & Safety
- **Management UI:** Create, rename, and view category product counts.
- **Referential Integrity:** Deletion of a category is blocked if one or more active products are assigned to it, prompting the owner to reassign items first.

---

## 20. Dedicated Low Stock Screen

A focused workflow page to manage reorders and stock replenishment.

### 20.1 View Specifications
- **Filtering Criteria:** Displays all products where $\text{quantity} \le \text{lowStockThreshold}$.
- **Prominent Out-of-Stock Separation:** Clear visual distinction or dedicated tab for items at 0 units.
- **Fast Action:** Direct 1-click `+ Restock` button on each row opening the stock adjustment modal.
- **Search & Category Filtering:** Dedicated search and filter controls to isolate specific vendor lines.

---

## 21. Settings & Shop Preferences

A lightweight configuration screen for store-level defaults.

### 21.1 Configuration Sections
- **Shop Profile:** Store Name (e.g., "The Heritage Craft & Décor"), Contact Person, Store Address / Tagline.
- **Inventory Defaults:**
  - Default Low-Stock Alert Threshold (Default: 5).
  - Default Currency Symbol (Default: `₹` INR).
  - Preferred Default Products View (Table View or Grid View).
- **Owner Account:** Change Admin Password, update registered email, active session info, and Logout.

---

## 22. Database Architecture & Indexing (MongoDB Atlas)

### 22.1 Collections Schema Overview

```
 [Users]
    ├── _id (ObjectId)
    ├── username (String)
    ├── email (String, Unique)
    ├── passwordHash (String)
    └── timestamps

 [Products]
    ├── _id (ObjectId)
    ├── name (String, Text Indexed)
    ├── category (String, Indexed)
    ├── sku (String, Unique Sparse Indexed)
    ├── quantity (Number, Indexed)
    ├── costPrice (Number)
    ├── sellingPrice (Number)
    ├── lowStockThreshold (Number)
    ├── description (String)
    ├── imageUrl (String)
    ├── imagePublicId (String)
    └── timestamps

 [Categories]
    ├── _id (ObjectId)
    ├── name (String, Unique)
    ├── description (String)
    └── timestamps

 [StockTransactions]
    ├── _id (ObjectId)
    ├── productId (ObjectId -> Products._id, Indexed)
    ├── changeAmount (Number)
    ├── previousQuantity (Number)
    ├── newQuantity (Number)
    ├── transactionType (Enum)
    ├── reason (String)
    └── createdAt (Date, Indexed)
```

### 22.2 Performance Indexing Strategy
- `Products.createIndex({ name: "text", sku: "text" })` for rapid catalog searches.
- `Products.createIndex({ category: 1, quantity: 1 })` for combined filtering and stock alerts.
- `Products.createIndex({ sku: 1 }, { unique: true, sparse: true })` to enforce SKU uniqueness when provided.
- `StockTransactions.createIndex({ productId: 1, createdAt: -1 })` for fast chronological audit lookups.

---

## 23. REST API Specifications

Base URL Prefix: `/api`

### 23.1 Authentication Endpoints
- `POST /api/auth/login` — Authenticate credentials, set HTTP-only JWT cookie.
- `POST /api/auth/logout` — Clear session cookie and invalidate token.
- `GET /api/auth/me` — Verify session and return authenticated admin profile.

### 23.2 Product Endpoints
- `GET /api/products` — List products (query params: `page`, `limit`, `search`, `category`, `status`, `sort`).
- `GET /api/products/:id` — Retrieve single product details with valuation.
- `POST /api/products` — Create product (multipart form with optional image upload).
- `PUT /api/products/:id` — Update product details and/or replace image.
- `DELETE /api/products/:id` — Delete product and remove associated Cloudinary image.

### 23.3 Stock & Transaction Endpoints
- `PATCH /api/products/:id/stock` — Adjust stock quantity (body: `type`, `amount`, `reason`).
- `GET /api/products/:id/stock-history` — Retrieve chronological audit log for product.

### 23.4 Category Endpoints
- `GET /api/categories` — List all categories with product counts.
- `POST /api/categories` — Create new category.
- `PUT /api/categories/:id` — Update category name.
- `DELETE /api/categories/:id` — Delete category (if no products attached).

### 23.5 Dashboard Endpoints
- `GET /api/dashboard/stats` — High-level metric counters and valuations.
- `GET /api/dashboard/recent` — Recently added and updated products.
- `GET /api/dashboard/low-stock` — Top low-stock and out-of-stock items.

---

## 24. Search, Filtering, Sorting & Pagination

- **Debounced Input:** Frontend debounces search typing (300ms) before triggering API queries.
- **Combined Query Filtering:** Backend queries seamlessly combine text search, category matching, and quantity thresholds.
- **Server-Driven Pagination:** Default limit of 20 items per page; prevents memory degradation when catalog expands into thousands of items.
- **Sort Orders:** Supports ascending/descending sorting across `name`, `quantity`, `sellingPrice`, and `createdAt`.

---

## 25. Inventory Calculations & Business Formulas

All inventory calculations reflect live database records:

$$\text{Total Products} = \sum (\text{Unique Active Product Records})$$

$$\text{Total Stock Units} = \sum_{i=1}^{n} \text{Quantity}_i$$

$$\text{Inventory Cost Value} = \sum_{i=1}^{n} (\text{Quantity}_i \times \text{CostPrice}_i)$$

$$\text{Estimated Selling Value} = \sum_{i=1}^{n} (\text{Quantity}_i \times \text{SellingPrice}_i)$$

$$\text{Potential Gross Margin} = \text{Estimated Selling Value} - \text{Inventory Cost Value}$$

$$\text{Low Stock Count} = \text{Count}(\text{Products with } 0 < \text{Quantity} \le \text{LowStockThreshold})$$

$$\text{Out of Stock Count} = \text{Count}(\text{Products with } \text{Quantity} = 0)$$

*Note: These figures represent estimated holding valuations, not realized retail revenue.*

---

## 26. Security, Privacy & Integrity

1. **Token Protection:** JWT stored strictly in `HTTP-only`, `Secure` cookies with `SameSite=Strict`.
2. **Password Standards:** `bcrypt` hashing with salt rounds $\ge 10$.
3. **Environment Security:** MongoDB connection strings, JWT secret keys, and Cloudinary API credentials reside only in server `.env`.
4. **CORS Governance:** Strict CORS headers allowing only the trusted frontend host domain.
5. **Payload Validation:** Express request sanitization and Mongoose type checking to prevent NoSQL injection.
6. **File Validation:** Binary MIME-type validation and 5MB size enforcement on upload handlers.

---

## 27. Non-Functional Requirements

- **Performance:** Dashboard and product list response time $< 300\text{ms}$ under standard broadband.
- **Reliability:** Zero-data-loss architecture; all state mutations are persisted to MongoDB before client confirmation.
- **Image Optimization:** Cloudinary automatic WebP formatting and responsive image delivery.
- **Responsive Viewports:** Tested across Desktop (1920x1080, 1440x900), Laptop (1366x768), Tablet (768x1024), and Mobile (375x812).
- **Usability:** Keyboard-accessible modal dismissals (`Esc`), informative empty states, and explicit destructive action confirmations.

---

## 28. MVP Scope (Version 1)

The following features constitute the mandatory MVP release:

- [x] Secure Shop Owner Authentication (Login / Logout).
- [x] Executive Overview Dashboard with live statistics and valuation cards.
- [x] Complete Product CRUD (Create, Read, Update, Delete).
- [x] Image Upload, Preview, Replace, and Cloudinary CDN storage.
- [x] Category Management with assignment and deletion guards.
- [x] Dual-pricing architecture (Cost Price & Selling Price in ₹ INR).
- [x] Quick Stock Adjustment Modal (Add, Remove, Set Exact).
- [x] Automated Stock Statuses (In Stock, Low Stock, Out of Stock).
- [x] Dedicated Low Stock screen.
- [x] Real-time Search, Category Filter, and Multi-Column Sorting.
- [x] Server-side Pagination for inventory tables.
- [x] Stock Transaction Audit Log per product.
- [x] Settings & Preferences page.
- [x] Responsive layout for laptop, tablet, and mobile browsers.

---

## 29. Out of Scope for Version 1

The following capabilities are explicitly deferred to post-MVP versions:

- Point-of-Sale (POS) barcode scanning or checkout register.
- Customer management, billing, invoicing, or GST tax filing.
- Multi-warehouse or multi-room tracking.
- Multi-user roles or employee permission tiers.
- Supplier purchase order lifecycle.
- AI-based image feature recognition.
- Automated sales forecasting or reorder automations.

---

## 30. Future Enhancements Roadmap

- **Phase 10:** Excel / CSV Bulk Product Import & Export.
- **Phase 11:** Mobile Camera Barcode & QR Code Scanning.
- **Phase 12:** Supplier Contact Directory & Purchase Order Tracking.
- **Phase 13:** Physical Shelf / Bin Location Tracking (e.g., Aisle 2, Shelf B).
- **Phase 14:** Sales Analytics, Revenue History, and Profitability Reports.

---

## 31. Acceptance Criteria

| Area | Acceptance Condition |
|---|---|
| **Auth** | Owner logs in securely with seed credentials; unauthorized requests receive 401 Unauthorized. |
| **Dashboard** | Valuation metrics match actual database product quantities and prices exactly. |
| **Images** | Uploaded photos display cleanly; replacing an image updates the asset and deletes the old Cloudinary file. |
| **Stock Adjust** | Updating stock writes a record to `StockTransactions`; negative stock is prevented with a 400 error. |
| **Search** | Typing a keyword filters results in $< 300\text{ms}$ matching name, SKU, or category. |
| **Safety** | Products cannot be deleted without clicking a confirmation dialog. |
| **Responsive** | Navigation collapses gracefully on mobile devices without overlapping elements. |

---

## 32. Phased Development Plan

```
 Phase 1: UI Design System (Google Stitch / Linear-inspired)
    │
 Phase 2: Project Setup (Vite, React, Tailwind, Express, Mongoose)
    │
 Phase 3: Frontend Scaffolding (Sidebar, Layout, Routing, Modals)
    │
 Phase 4: Backend REST APIs (Auth, Products, Stock, Categories)
    │
 Phase 5: Database Integration (MongoDB Atlas Models, Indexes)
    │
 Phase 6: Cloudinary Image Storage Pipeline
    │
 Phase 7: Full Stack Integration (Axios Interceptors, React Query/State)
    │
 Phase 8: Verification, Stress Testing & Responsiveness
    │
 Phase 9: Production Deployment & Seed Configuration
```

---

## 33. AI Development Agent Rules

Any AI development agent implementing this project must adhere strictly to these rules:

1. **PRD as Single Source of Truth:** Read and follow all specifications in `dev/prd.md`.
2. **Follow Stack Constraints:** Strictly adhere to React, Vite, Tailwind CSS, Express, MongoDB Atlas, and Cloudinary.
3. **No Phantom Code:** Never claim a feature is complete until it is fully wired to real endpoints and verified.
4. **Zero Hardcoded Data:** Use real API responses and database queries; do not hardcode mock data in production builds.
5. **Scope Guardrails:** Do not implement out-of-scope features (e.g., POS, billing, multi-user) without user approval.
6. **Credential Hygiene:** Never expose Cloudinary, MongoDB, or JWT secrets in client code or Git commits.
7. **Graceful Error Handling:** Implement visual empty states, loading indicators, and informative error toasts across all views.
8. **Incremental Progression:** Complete each phase sequentially, verifying stability before proceeding.

---

## 34. Final Product Vision

**Stockroom** serves as the shop owner’s digital backroom. Upon opening the application on a laptop or mobile phone, the owner can instantly identify any gift or décor piece by its photograph, see the exact quantity remaining on the shelves, view current acquisition and selling prices, and make inventory adjustments in seconds. It combines minimal SaaS design with dependable, real-world utility for daily retail store operations.
