"use client";

import { useState } from "react";
import styles from "./dashboard.module.css";
import Link from "next/link";

// Mock Data for Phase 1
const MOCK_SHOP = {
  name: "Osu Pharmacy (Accra)",
  status: "active",
  whatsapp: "+233555000000",
};

const MOCK_INVENTORY = [
  { id: "p1", name: "Accu-Chek Active Strips (50ct)", price: 18.50, inStock: true, category: "Test Strips" },
  { id: "p2", name: "Humalog Insulin Pen", price: 45.00, inStock: false, category: "Medication" },
  { id: "p3", name: "Contour Next Glucometer", price: 35.00, inStock: true, category: "Device" },
];

export default function Dashboard() {
  const [inventory, setInventory] = useState(MOCK_INVENTORY);

  const toggleStock = (id: string) => {
    setInventory(prev => prev.map(item => 
      item.id === id ? { ...item, inStock: !item.inStock } : item
    ));
  };

  return (
    <div className={styles.container}>
      {/* Sidebar */}
      <aside className={styles.sidebar}>
        <div className={styles.logo}>HEEDKEA HUB</div>
        <nav className={styles.nav}>
          <a href="#" className={styles.activeLink}>Inventory</a>
          <a href="#" className={styles.link}>Store Profile</a>
          <a href="#" className={styles.link}>Billing ($15/mo)</a>
        </nav>
        <Link href="/" className={styles.logout}>Sign Out</Link>
      </aside>

      {/* Main Content */}
      <main className={styles.main}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>Welcome, {MOCK_SHOP.name}</h1>
            <p className={styles.subtitle}>Your store is currently <span className={styles.statusActive}>LIVE</span> to nearby patients.</p>
          </div>
          <div className={styles.whatsappBadge}>
            Orders sent to: <strong>{MOCK_SHOP.whatsapp}</strong>
          </div>
        </header>

        <section className={styles.inventorySection}>
          <div className={styles.sectionHeader}>
            <h2>Manage Inventory</h2>
            <button className={styles.addBtn}>+ Add Product from Master List</button>
          </div>

          <div className={styles.table}>
            <div className={styles.tableHeader}>
              <div className={styles.colName}>Product</div>
              <div className={styles.colCategory}>Category</div>
              <div className={styles.colPrice}>Price</div>
              <div className={styles.colStatus}>Stock Status</div>
            </div>

            {inventory.map(item => (
              <div key={item.id} className={styles.tableRow}>
                <div className={styles.colName}>
                  <strong>{item.name}</strong>
                </div>
                <div className={styles.colCategory}>
                  <span className={styles.tag}>{item.category}</span>
                </div>
                <div className={styles.colPrice}>
                  <input type="number" defaultValue={item.price.toFixed(2)} className={styles.priceInput} />
                </div>
                <div className={styles.colStatus}>
                  <button 
                    onClick={() => toggleStock(item.id)}
                    className={`${styles.toggleBtn} ${item.inStock ? styles.inStock : styles.outOfStock}`}
                  >
                    {item.inStock ? "IN STOCK" : "OUT OF STOCK"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
