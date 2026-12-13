import React, { useEffect, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  Linking,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { tabScrollPaddingBottom } from "@/constants/layout";
import { GradientCard } from "@/components/GradientCard";
import * as Haptics from "expo-haptics";
import { useApp } from "@/context/AppContext";
import { PremiumModal } from "@/components/PremiumModal";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { normalizePhoneForWhatsApp } from "@/lib/phone";

// Real marketplace data from Supabase (shops / master_products / shop_inventory).
// No sample listings. The directory (including the honest empty state) is
// visible to everyone; HEEDKEA PRO gates only ordering, never browsing an
// empty room. Load errors are shown as errors, distinct from "no listings".
interface ShopListing { name: string; address: string; phone: string; price: number }
interface ProductListing {
  id: string; name: string; category: string; desc: string;
  price: string; shops: ShopListing[];
}

type MarketplaceResult = { products: ProductListing[]; error: string | null };

async function fetchMarketplace(): Promise<MarketplaceResult> {
  if (!isSupabaseConfigured) {
    return { products: [], error: "The pharmacy directory is not configured in this build, so listings cannot be loaded." };
  }
  const { data, error } = await supabase
    .from("shop_inventory")
    .select("price, in_stock, master_products(id,name,category,description), shops(name,address,whatsapp_number,subscription_status)")
    .eq("in_stock", true)
    .limit(100);
  if (error) {
    return { products: [], error: "Listings could not be loaded. Check your connection and try again." };
  }
  if (!data) return { products: [], error: null };
  const byProduct = new Map<string, ProductListing & { minPrice: number }>();
  for (const row of data as any[]) {
    const prod = row.master_products; const shop = row.shops;
    if (!prod || !shop || shop.subscription_status !== "active") continue;
    const price = Number(row.price);
    if (!byProduct.has(prod.id)) {
      byProduct.set(prod.id, {
        id: prod.id, name: prod.name, category: prod.category,
        desc: prod.description ?? "", price: "", minPrice: price, shops: [],
      });
    }
    const entry = byProduct.get(prod.id)!;
    if (Number.isFinite(price)) entry.minPrice = Math.min(entry.minPrice, price);
    const shopKey = `${shop.name}|${shop.whatsapp_number ?? ""}`;
    if (!entry.shops.some((x) => `${x.name}|${x.phone}` === shopKey)) {
      entry.shops.push({ name: shop.name, address: shop.address ?? "", phone: shop.whatsapp_number ?? "", price });
    }
  }
  const products = [...byProduct.values()].map(({ minPrice, ...rest }) => ({
    ...rest,
    // "from" because different shops may charge different prices.
    price: Number.isFinite(minPrice) ? `from GH₵${minPrice.toFixed(2)}` : "Price on request",
  }));
  return { products, error: null };
}

export default function MarketplaceScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isPro } = useApp();
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [showPremium, setShowPremium] = useState(false);
  const [products, setProducts] = useState<ProductListing[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");

  const load = React.useCallback(async () => {
    setLoadingProducts(true);
    const result = await fetchMarketplace();
    setProducts(result.products);
    setLoadError(result.error);
    setLoadingProducts(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const categories = [
    { id: "all", label: "All" },
    { id: "device", label: "Devices" },
    { id: "test_strips", label: "Test Strips" },
    { id: "glucose_rescue", label: "Glucose Rescue" },
    { id: "accessories", label: "Accessories" },
  ];

  const q = query.trim().toLowerCase();
  const filteredProducts = products.filter((p) => {
    if (activeCategory !== "all" && p.category !== activeCategory) return false;
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.desc.toLowerCase().includes(q) ||
      p.shops.some((s) => s.name.toLowerCase().includes(q) || s.address.toLowerCase().includes(q))
    );
  });

  const handleWhatsAppOrder = async (shop: ShopListing, product: ProductListing) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // No-number check BEFORE the PRO gate: never sell PRO for an order
    // that cannot be started even with PRO.
    const phone = normalizePhoneForWhatsApp(shop.phone);
    if (!phone) {
      Alert.alert("No contact number", `${shop.name} has not provided a WhatsApp number, so an order cannot be started from here — with or without HEEDKEA PRO.`);
      return;
    }
    if (!isPro) {
      // Browsing is free; ordering is the HEEDKEA PRO feature.
      setShowPremium(true);
      return;
    }
    const shopPrice = Number.isFinite(shop.price) ? `GH₵${shop.price.toFixed(2)} at your shop` : "price on request";
    const message = `Hello ${shop.name}, I found you on HEEDKEA. I would like to order: ${product.name} (${shopPrice}). Please confirm the price and whether you are open for delivery.`;
    // Ghana local numbers (0244…) must become 233… or WhatsApp opens
    // to nobody; normalizePhoneForWhatsApp handles that.
    const url = `whatsapp://send?phone=${phone}&text=${encodeURIComponent(message)}`;
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        Alert.alert(
          "WhatsApp Not Found",
          "It seems WhatsApp is not installed on your device. Please install it to message pharmacies directly.",
          [{ text: "OK" }]
        );
        return;
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert(
        "Could not open WhatsApp",
        `WhatsApp could not be opened, so no order message was started. You can message ${shop.name} yourself on +${phone}.`
      );
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          style={[styles.searchBtn, { backgroundColor: colors.muted }]}
          accessibilityLabel="Go back"
          accessibilityRole="button"
          onPress={() => router.back()}
        >
          <Ionicons name="arrow-back" size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Local Health Hub</Text>
          <View style={styles.locationRow}>
            <Ionicons name="location" size={14} color={colors.accent} />
            <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>Partner pharmacies in Ghana, as they join</Text>
          </View>
        </View>
        <TouchableOpacity
          style={[styles.searchBtn, { backgroundColor: colors.muted }]}
          accessibilityLabel={searchOpen ? "Close search" : "Search products and pharmacies"}
          accessibilityRole="button"
          onPress={() => {
            setSearchOpen((open) => !open);
            if (searchOpen) setQuery("");
          }}
        >
          <Ionicons name={searchOpen ? "close" : "search"} size={20} color={colors.foreground} />
        </TouchableOpacity>
      </View>

      {searchOpen && (
        <View style={[styles.searchRow, { borderBottomColor: colors.border }]}>
          <Ionicons name="search" size={18} color={colors.mutedForeground} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search products, pharmacies, areas..."
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground, backgroundColor: colors.muted }]}
            accessibilityLabel="Search products and pharmacies"
            autoFocus
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery("")} accessibilityRole="button" accessibilityLabel="Clear search" style={styles.clearBtn}>
              <Ionicons name="close-circle" size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>
      )}

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: tabScrollPaddingBottom(insets.bottom) }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* AI Suggestion Hero */}
        <GradientCard gradient padding={20} style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={[styles.aiBadge, { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
              <Ionicons name="sparkles" size={14} color="#fff" />
              <Text style={styles.aiBadgeText}>SUPPLY REMINDER</Text>
            </View>
          </View>
          <Text style={styles.heroTitle}>
            {products.length > 0
              ? "Browse supplies from listed partner pharmacies. Ordering is a HEEDKEA PRO feature."
              : "No partner pharmacies are listed yet. When pharmacies join, their real stock will appear here — browsing is free."}
          </Text>
          {products.some((p) => p.category === "test_strips") ? (
            <TouchableOpacity
              style={styles.heroBtn}
              onPress={() => setActiveCategory("test_strips")}
              accessibilityRole="button"
              accessibilityLabel="Show test strip listings"
            >
              <Text style={styles.heroBtnText}>View Test Strips</Text>
              <Ionicons name="arrow-forward" size={16} color={colors.primary} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.heroBtn}
              onPress={load}
              accessibilityRole="button"
              accessibilityLabel="Check again for pharmacy listings"
            >
              <Text style={styles.heroBtnText}>{loadingProducts ? "Checking…" : "Check again"}</Text>
              <Ionicons name="refresh" size={16} color={colors.primary} />
            </TouchableOpacity>
          )}
        </GradientCard>

        {/* OTC Compliance Disclaimer — required for health marketplace listings */}
        <View style={[styles.otcDisclaimer, { backgroundColor: colors.muted, borderColor: colors.border }]}>
          <Ionicons name="shield-checkmark" size={14} color={colors.mutedForeground} />
          <Text style={[styles.otcDisclaimerText, { color: colors.mutedForeground }]}>
            HEEDKEA is a local pharmacy directory — not a seller or pharmacy. All listed products are over-the-counter (OTC) wellness supplies. Purchases are fulfilled directly by the pharmacy. Always consult your healthcare provider before purchasing medical supplies.
          </Text>
        </View>

        {/* Categories */}
        <ScrollView 
          horizontal 
          showsHorizontalScrollIndicator={false}
          style={styles.categoriesContainer}
          contentContainerStyle={{ gap: 10, paddingHorizontal: 16 }}
        >
          {categories.map(cat => (
            <TouchableOpacity
              key={cat.id}
              style={[
                styles.categoryPill, 
                { 
                  backgroundColor: activeCategory === cat.id ? "#0369A1" : colors.muted,
                  borderColor: activeCategory === cat.id ? "#0369A1" : colors.border
                }
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setActiveCategory(cat.id);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeCategory === cat.id }}
              accessibilityLabel={`Show ${cat.label} listings`}
            >
              <Text style={[
                styles.categoryText, 
                { color: activeCategory === cat.id ? "#fff" : colors.foreground }
              ]}>
                {cat.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Product Feed */}
        <View style={styles.feed}>
          {loadingProducts && (
            <View style={styles.stateBox} accessibilityLiveRegion="polite">
              <ActivityIndicator size="large" color={colors.accent} accessibilityLabel="Loading pharmacy listings" />
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Loading listings...</Text>
            </View>
          )}
          {!loadingProducts && loadError && (
            <View style={[styles.stateBox, { backgroundColor: colors.muted, borderColor: colors.border, borderWidth: 1, borderRadius: 12 }]} accessibilityRole="alert">
              <Ionicons name="cloud-offline-outline" size={28} color={colors.mutedForeground} />
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>Could not load listings</Text>
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>{loadError}</Text>
              <TouchableOpacity style={[styles.retryBtn, { backgroundColor: "#0369A1" }]} onPress={load} accessibilityRole="button" accessibilityLabel="Retry loading listings">
                <Text style={styles.retryBtnText}>Try again</Text>
              </TouchableOpacity>
            </View>
          )}
          {!loadingProducts && !loadError && products.length === 0 && (
            <View style={styles.stateBox}>
              <Ionicons name="storefront-outline" size={36} color={colors.mutedForeground} />
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>No pharmacies listed yet</Text>
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                Partner pharmacies and their real stock will appear here as they join. There is nothing to order yet, and browsing this directory is free.
              </Text>
            </View>
          )}
          {!loadingProducts && !loadError && products.length > 0 && filteredProducts.length === 0 && (
            <View style={styles.stateBox}>
              <Ionicons name="search-outline" size={32} color={colors.mutedForeground} />
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>No matches</Text>
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                Nothing matches {q ? `"${query.trim()}"` : "this category"} in the current listings. Try a different search or category.
              </Text>
            </View>
          )}
          {filteredProducts.map(product => (
            <View key={product.id} style={[styles.productCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              {/* Note: using a styled View instead of real Image to prevent unoptimized loading issues in scaffold */}
              <View style={[styles.productImagePlaceholder, { backgroundColor: colors.muted }]}>
                <Ionicons 
                  name={product.category === 'medication' ? 'medical' : product.category === 'test_strips' ? 'water' : 'hardware-chip'} 
                  size={48} 
                  color={colors.mutedForeground} 
                />
              </View>
              
              <View style={styles.productInfo}>
                <Text style={[styles.productName, { color: colors.foreground }]}>{product.name}</Text>
                <Text style={[styles.productPrice, { color: colors.foreground }]}>{product.price}</Text>
                <Text style={[styles.productDesc, { color: colors.mutedForeground }]} numberOfLines={2}>
                  {product.desc}
                </Text>

                <View style={styles.shopsContainer}>
                  <Text style={[styles.shopsLabel, { color: colors.foreground }]}>Listed at:</Text>
                  {product.shops.map((shop, idx) => (
                    <View key={idx} style={[styles.shopRow, { backgroundColor: colors.muted }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.shopName, { color: colors.foreground }]}>{shop.name}</Text>
                        {shop.address ? <Text style={[styles.shopDistance, { color: colors.mutedForeground }]}>{shop.address}</Text> : null}
                        {Number.isFinite(shop.price) ? <Text style={[styles.shopDistance, { color: colors.foreground }]}>GH₵{shop.price.toFixed(2)} here</Text> : null}
                        {!normalizePhoneForWhatsApp(shop.phone) ? <Text style={[styles.shopDistance, { color: colors.mutedForeground }]}>No WhatsApp number listed — ordering unavailable</Text> : null}
                      </View>
                      <TouchableOpacity
                        style={[styles.whatsappBtn, { backgroundColor: isPro ? "#15803D" : "#0369A1" }]}
                        onPress={() => handleWhatsAppOrder(shop, product)}
                        accessibilityRole="button"
                        accessibilityLabel={isPro ? `Order ${product.name} from ${shop.name} on WhatsApp` : `Ordering is a HEEDKEA PRO feature. View PRO plans`}
                      >
                        <Ionicons name={isPro ? "logo-whatsapp" : "lock-closed"} size={16} color="#fff" />
                        <Text style={styles.whatsappText}>{isPro ? "Order" : "Order · PRO"}</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          ))}
        </View>

      </ScrollView>

      <PremiumModal visible={showPremium} onClose={() => setShowPremium(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: 16, paddingBottom: 16, borderBottomWidth: 1,
  },
  headerTitle: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  locationRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  headerSub: { fontSize: 13, fontFamily: "Inter_500Medium" },
  searchBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1 },
  searchInput: { flex: 1, minHeight: 48, borderRadius: 12, paddingHorizontal: 14, fontSize: 15, fontFamily: "Inter_400Regular" },
  clearBtn: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  stateBox: { alignItems: "center", gap: 8, paddingVertical: 32, paddingHorizontal: 20 },
  stateTitle: { fontSize: 17, fontFamily: "Inter_700Bold", textAlign: "center" },
  stateText: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20, textAlign: "center" },
  retryBtn: { marginTop: 8, minHeight: 48, paddingHorizontal: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  retryBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  
  scroll: { paddingTop: 16 },
  
  heroCard: { marginHorizontal: 16, marginBottom: 24, borderRadius: 20 },
  heroTop: { marginBottom: 12 },
  aiBadge: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  aiBadgeText: { color: "#fff", fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
  heroTitle: { color: "#fff", fontSize: 16, fontFamily: "Inter_600SemiBold", lineHeight: 24, marginBottom: 16 },
  heroBtn: { backgroundColor: "#fff", alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, minHeight: 48, borderRadius: 12 },
  heroBtnText: { color: "#111", fontSize: 14, fontFamily: "Inter_700Bold" },

  categoriesContainer: { marginBottom: 20 },
  categoryPill: { paddingHorizontal: 16, minHeight: 48, justifyContent: "center", borderRadius: 24, borderWidth: 1 },
  categoryText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },

  feed: { paddingHorizontal: 16, gap: 16 },
  productCard: { borderRadius: 20, borderWidth: 1, overflow: "hidden" },
  productImagePlaceholder: { height: 140, width: "100%", alignItems: "center", justifyContent: "center" },
  productInfo: { padding: 16 },
  productName: { fontSize: 18, fontFamily: "Inter_700Bold", marginBottom: 4 },
  productPrice: { fontSize: 16, fontFamily: "Inter_700Bold", marginBottom: 6 },
  productDesc: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18, marginBottom: 16 },
  
  shopsContainer: { gap: 8 },
  shopsLabel: { fontSize: 13, fontFamily: "Inter_600SemiBold", marginBottom: 4 },
  shopRow: { flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 12 },
  shopName: { fontSize: 14, fontFamily: "Inter_600SemiBold", marginBottom: 2 },
  shopDistance: { fontSize: 12, fontFamily: "Inter_500Medium" },
  whatsappBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, minHeight: 48, borderRadius: 10 },
  whatsappText: { color: "#fff", fontSize: 13, fontFamily: "Inter_700Bold" },

  paywallOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(10, 22, 40, 0.8)",
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  paywallTitle: { fontSize: 24, fontFamily: "Inter_700Bold", textAlign: "center", marginBottom: 12 },
  paywallSub: { fontSize: 15, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 22, marginBottom: 24 },
  paywallBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 24, paddingVertical: 14, borderRadius: 16 },
  paywallBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_600SemiBold" },
  otcDisclaimer: {
    flexDirection: "row", alignItems: "flex-start", gap: 8,
    marginHorizontal: 16, marginBottom: 16,
    padding: 12, borderRadius: 12, borderWidth: 1,
  },
  otcDisclaimerText: { flex: 1, fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
});
