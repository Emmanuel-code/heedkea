import Link from "next/link";
import styles from "./page.module.css";

export default function Home() {
  return (
    <main className={styles.main}>
      <div className={styles.hero}>
        <div className={styles.logoBadge}>
          <span className={styles.sparkle}>✦</span>
          <span>HEEDKEA BUSINESS</span>
        </div>
        <h1 className={styles.title}>
          Reach thousands of local patients instantly.
        </h1>
        <p className={styles.subtitle}>
          The HEEDKEA Local Health Hub connects your pharmacy directly to patients who need test strips, glucometers, and medications in your exact city.
        </p>

        <div className={styles.ctaBox}>
          <div className={styles.valueProps}>
            <div className={styles.prop}>
              <strong>📍 Hyper-Local</strong>
              <span>We only route patients within 10km of your pharmacy.</span>
            </div>
            <div className={styles.prop}>
              <strong>💬 Zero-Friction Sales</strong>
              <span>Orders come directly to your WhatsApp. No complex dashboards.</span>
            </div>
            <div className={styles.prop}>
              <strong>🤖 AI Restock Alerts</strong>
              <span>Our AI predicts when patients are out of strips and points them to you.</span>
            </div>
          </div>

          <div className={styles.actions}>
            <Link href="/dashboard" className={styles.primaryBtn}>
              Enter Partner Dashboard
            </Link>
            <p className={styles.disclaimer}>
              Only $15/month. Cancel anytime.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
