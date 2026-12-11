# Data model (ERD)

Written from the Mongoose schemas in `server/src/models/` (11 models, MongoDB Atlas). Money is always an integer
number of **piastres** (EGP x 100). Every record that belongs to a restaurant carries `restaurantId`, and staff
queries take it from the logged-in user, never from the request.

```mermaid
erDiagram
    Restaurant ||--|| Subscription : "has exactly one"
    Plan |o--o{ Subscription : "planId (optional)"
    Restaurant ||--o{ User : "staff (admin has none)"
    Restaurant ||--o{ Table : has
    Restaurant ||--o{ Category : has
    Restaurant ||--o{ MenuItem : has
    Category ||--o{ MenuItem : groups
    Restaurant ||--o{ Order : receives
    Table ||--o{ Order : "placed at"
    MenuItem ||--o{ OrderLine : "copied into"
    Order ||--|{ OrderLine : "1 to 30 embedded"
    Order ||--o{ Payment : "Paymob callbacks"
    Order ||--o| Rating : "rated once"
    Restaurant ||--o{ Payment : "merchant of"
    Restaurant ||--o{ Rating : receives
    User |o--o{ Order : "byUserId in statusHistory"
    User |o--o{ Payment : "refundedBy"

    Restaurant {
        ObjectId _id PK
        string name "2-80"
        string slug UK "a-z 0-9 -"
        string status "active | suspended"
        string currency "EGP"
        date createdAt
        date updatedAt
    }
    Plan {
        ObjectId _id PK
        string name UK "case-insensitive"
        int pricePiastresPerMonth
        int maxTables "null = unlimited"
        int maxManagers "null = unlimited"
        string[] features "max 10"
    }
    Subscription {
        ObjectId _id PK
        ObjectId restaurantId FK,UK
        ObjectId planId FK "optional"
        string plan "plan name, copied"
        int pricePiastresPerMonth
        string status "trial | active | past_due | suspended"
        date currentPeriodEnd
        date pastDueSince "only while past_due"
    }
    User {
        ObjectId _id PK
        ObjectId restaurantId FK "null only for platform_admin"
        string name
        string email UK
        string passwordHash "bcrypt, never selected"
        string role "platform_admin | manager | kitchen | waiter"
        boolean active
        int tokenVersion "bumped to end sessions"
    }
    Table {
        ObjectId _id PK
        ObjectId restaurantId FK
        string number "unique per restaurant"
        string qrToken UK "random, in the QR code"
        boolean active
    }
    Category {
        ObjectId _id PK
        ObjectId restaurantId FK
        string name "max 50"
        int sortOrder
        boolean active "false = hidden"
    }
    MenuItem {
        ObjectId _id PK
        ObjectId restaurantId FK
        ObjectId categoryId FK
        string name "max 80"
        string description "max 300"
        int pricePiastres
        boolean isAvailable "false = sold out"
        boolean active "false = off the menu"
        int sortOrder
        string imageUrl "Cloudinary"
        string imagePublicId
    }
    Order {
        ObjectId _id PK
        ObjectId restaurantId FK
        ObjectId tableId FK
        string tableNumber "copied"
        string shortCode "4 chars, unique per restaurant per day"
        string day "Cairo day YYYY-MM-DD"
        string note "max 200"
        int totalPiastres
        string status "pending_payment | payment_failed | paid | preparing | ready | served | refunded | expired"
        string trackingToken UK "guest proof of ownership"
        string clientRequestId UK "idempotency key"
        string paymobOrderId "current attempt"
        string paymobClientSecret "select false"
        date paidAt
        date expiredAt
        boolean seeded "demo history only"
    }
    OrderLine {
        ObjectId menuItemId FK
        string name "copied at order time"
        int unitPricePiastres
        int qty "1-20"
        int lineTotalPiastres
    }
    Payment {
        ObjectId _id PK
        ObjectId restaurantId FK
        ObjectId orderId FK
        string paymobOrderId
        string paymobTransactionId UK "sparse"
        int amountPiastres
        boolean success
        boolean hmacValid
        mixed raw "callback as received"
        boolean needsRefund "paid but order expired or already paid"
        string refundReason "order_expired | order_already_paid"
        string refundNote
        date refundedAt
        ObjectId refundedBy FK
        date receivedAt
    }
    Rating {
        ObjectId _id PK
        ObjectId restaurantId FK
        ObjectId orderId FK,UK
        int stars "1-5"
        string comment "max 300"
        date createdAt
    }
    JobLock {
        string _id PK "job name"
        date lockedUntil "lease"
        string owner
        date lastStartedAt
        date lastFinishedAt
        mixed lastSummary
        string lastError
    }
```

Notes on what the diagram cannot show:

- `OrderLine` is not a collection: it is the embedded `items` array of an `Order` (as are `paymentAttempts` and
  `statusHistory`, which are not drawn). Name and price are copied at order time, so menu edits never change old orders.
- `JobLock` has no relations: one document per background job (`expire-orders`, `subscriptions`), a lease so only one
  server instance runs a job at a time.
- All models except `Rating` and `JobLock` use `{ timestamps: true }` (`createdAt`, `updatedAt`); `Rating` has only
  `createdAt` (ratings are never edited).
- Nothing is hard-deleted: categories, menu items, tables and accounts are switched off with `active: false`; plans are
  never deleted.

## Indexes

From the schemas. Migrations in `server/migrations/` create the same indexes on existing databases.

| Collection | Index | Kind | Used for |
| --- | --- | --- | --- |
| restaurants | `slug` | unique | restaurant address / admin create |
| users | `email` | unique | login |
| tables | `qrToken` | unique | QR code lookup |
| tables | `restaurantId, number` | unique | one "Table 7" per restaurant |
| categories | `restaurantId, sortOrder` | | menu order |
| menuitems | `restaurantId, categoryId` | | menu by category |
| plans | `name` (collation en, strength 2) | unique | no duplicate plan names, any capitals |
| subscriptions | `restaurantId` | unique | exactly one per restaurant |
| subscriptions | `status, currentPeriodEnd` | | nightly subscriptions job |
| orders | `trackingToken` | unique | guest tracking link |
| orders | `clientRequestId` | unique | a double tap never creates a second order |
| orders | `restaurantId, day, shortCode` | unique, partial (`day` is a string) | order code unique per restaurant per Cairo day |
| orders | `restaurantId, status, createdAt -1` | | kitchen / waiter board |
| orders | `restaurantId, createdAt -1, _id -1` | | manager list: newest / oldest |
| orders | `restaurantId, totalPiastres -1, createdAt -1, _id -1` | | manager list sorted by total |
| orders | `restaurantId, status, paidAt` | | manager analytics |
| orders | `createdAt -1, _id -1` | | admin list, every restaurant |
| orders | `status, paidAt` | | admin sales analytics |
| orders | `createdAt` | | admin orders-by-status |
| orders | `status, updatedAt` | | expire-orders job |
| orders | `paymentAttempts.paymobOrderId` | | match a Paymob callback to its order |
| orders | `paymobOrderId` | sparse | same, for orders from before attempts existed |
| payments | `paymobTransactionId` | unique, sparse | the same callback delivered twice is stored once |
| payments | `restaurantId, orderId` | | payments of an order |
| payments | `receivedAt -1` | partial (`needsRefund: true`) | admin refund list |
| ratings | `orderId` | unique | one rating per order |
| ratings | `restaurantId, createdAt -1` | | manager overview, admin averages |

TODO: confirm against the live Atlas database with `npm run migrate:status` (this table is from the code, not from a
live `getIndexes()`).
