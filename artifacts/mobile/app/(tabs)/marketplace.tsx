import React, { useEffect, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Image,
  Linking,
  Platform,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { GradientCard } from "@/components/GradientCard";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { useApp } from "@/context/AppContext";
import { PremiumModal } from "@/components/PremiumModal";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";

// Real marketplace data from Supabase (shops / master_products / shop_inventory).
// No sample listings: when no active pharmacies have inventory, the screen
// shows an honest empty state. PRO gate below is unchanged.
interface ShopListing { name: string; address: string; phone: string }
interface ProductListing {
  id: string; name: string; category: string; desc: string;
  price: string; shops: ShopListing[];
}

async function fetchMarketplace(): Promise<ProductListing[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from("shop_inventory")
    .select("price, in_stock, master_products(id,name,category,description), shops(name,address,whatsapp_number,subscription_status)")
    .eq("in_stock", true);
  if (error || !data) return [];
  const byProduct = new Map<string, ProductListing>();
  for (const row of data as any[]) {
    const prod = row.master_products; const shop = row.shops;
    if (!prod || !shop || shop.subscription_status !== "active") continue;
    if (!byProduct.has(prod.id)) {
      byProduct.set(prod.id, {
        id: prod.id, name: prod.name, category: prod.category,
        desc: prod.description ?? "", price: `GH₵${Number(row.price).toFixed(2)}`, shops: [],
      });
    }
    byProduct.get(prod.id)!.shops.push({ name: shop.name, address: shop.address, phone: shop.whatsapp_number });
  }
  return [...byProduct.values()];
}

export default function MarketplaceScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { condition, profile, isPro } = useApp();
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [showPremium, setShowPremium] = useState(false);
  const [products, setProducts] = useState<ProductListing[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchMarketplace()
      .then((rows) => { if (!cancelled) setProducts(rows); })
      .finally(() => { if (!cancelled) setLoadingProducts(false); });
    return () => { cancelled = true; };
  }, []);

  const categories = [
    { id: "all", label: "All" },
    { id: "device", label: "Devices" },
    { id: "test_strips", label: "Test Strips" },
    { id: "glucose_rescue", label: "Glucose Rescue" },
    { id: "accessories", label: "Accessories" },
  ];

  const filteredProducts = activeCategory === "all"
    ? products
    : products.filter(p => p.category === activeCategory);

  const handleWhatsAppOrder = (shop: ShopListing, product: ProductListing) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const message = `Hello ${shop.name}, I found you on HEEDKEA. I would like to order: ${product.name} (${product.price}). Are you currently open for delivery?`;
    const url = `whatsapp://send?phone=${shop.phone}&text=${encodeURIComponent(message)}`;
    
    Linking.canOpenURL(url).then(supported => {
      if (supported) {
        Linking.openURL(url);
      } else {
        Alert.alert(
          "WhatsApp Not Found",
          "It seems WhatsApp is not installed on your device. Please install it to message pharmacies directly.",
          [{ text: "OK" }]
        );
      }
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: colors.border }]}>
        <View>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Local Health Hub</Text>
          <View style={styles.locationRow}>
            <Ionicons name="location" size={14} color={colors.accent} />
            <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>Showing shops near Accra, Ghana</Text>
          </View>
        </View>
        <TouchableOpacity
          style={[styles.searchBtn, { backgroundColor: colors.muted }]}
          accessibilityLabel="Search local health shops"
          accessibilityRole="button"
          onPress={() => {
            if (!isPro) {
              setShowPremium(true);
            }
          }}
        >
          <Ionicons name="search" size={20} color={colors.foreground} />
        </TouchableOpacity>
      </View>

      <ScrollView 
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 100 }]}
        showsVerticalScrollIndicator={false}
        scrollEnabled={isPro}
      >
        {/* AI Suggestion Hero */}
        <GradientCard padding={20} style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={[styles.aiBadge, { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
              <Ionicons name="sparkles" size={14} color="#fff" />
              <Text style={styles.aiBadgeText}>SUPPLY REMINDER</Text>
            </View>
          </View>
          <Text style={styles.heroTitle}>
            Order test strips and supplies from partner pharmacies near you.
          </Text>
          <TouchableOpacity 
            style={styles.heroBtn}
            onPress={() => setActiveCategory("test_strips")}
          >
            <Text style={styles.heroBtnText}>Restock Now</Text>
            <Ionicons name="arrow-forward" size={16} color={colors.primary} />
          </TouchableOpacity>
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
                  backgroundColor: activeCategory === cat.id ? colors.primary : colors.muted,
                  borderColor: activeCategory === cat.id ? colors.primary : colors.border
                }
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setActiveCategory(cat.id);
              }}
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
          {!loadingProducts && filteredProducts.length === 0 && (
            <View style={[styles.otcDisclaimer, { backgroundColor: colors.muted, borderColor: colors.border }]}>
              <Ionicons name="storefront-outline" size={14} color={colors.mutedForeground} />
              <Text style={[styles.otcDisclaimerText, { color: colors.mutedForeground }]}>
                No pharmacies listed yet. Partner pharmacies and their real stock will appear here as they join.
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
                <Text style={[styles.productPrice, { color: colors.primary }]}>{product.price}</Text>
                <Text style={[styles.productDesc, { color: colors.mutedForeground }]} numberOfLines={2}>
                  {product.desc}
                </Text>

                <View style={styles.shopsContainer}>
                  <Text style={[styles.shopsLabel, { color: colors.foreground }]}>Available at nearby shops:</Text>
                  {product.shops.map((shop, idx) => (
                    <View key={idx} style={[styles.shopRow, { backgroundColor: colors.muted }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.shopName, { color: colors.foreground }]}>{shop.name}</Text>
                        <Text style={[styles.shopDistance, { color: colors.mutedForeground }]}>{shop.distance} away</Text>
                      </View>
                      <TouchableOpacity 
                        style={styles.whatsappBtn}
                        onPress={() => handleWhatsAppOrder(shop, product)}
                      >
                        <Ionicons name="logo-whatsapp" size={16} color="#fff" />
                        <Text style={styles.whatsappText}>Order</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          ))}
        </View>

      </ScrollView>

      {!isPro && (
        <View style={StyleSheet.absoluteFill}>
          {/* ISSUE-028: BlurView fallback for Android < 12 */}
          {Platform.OS === "android" ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.70)" }]} />
          ) : (
            <BlurView intensity={20} tint="dark" style={StyleSheet.absoluteFill} />
          )}
          <View style={styles.paywallOverlay}>
            <Ionicons name="cart" size={48} color={colors.primary} style={{ marginBottom: 16 }} />
            <Text style={[styles.paywallTitle, { color: colors.foreground }]}>Local Health Hub is a PRO Feature</Text>
            <Text style={[styles.paywallSub, { color: colors.mutedForeground }]}>
              Upgrade to HEEDKEA PRO to order health supplies directly from nearby pharmacies with zero markup.
            </Text>
            <TouchableOpacity 
              style={[styles.paywallBtn, { backgroundColor: colors.primary }]}
              onPress={() => setShowPremium(true)}
            >
              <Text style={styles.paywallBtnText}>Unlock Local Hub</Text>
              <Ionicons name="lock-open" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      )}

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
  searchBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  
  scroll: { paddingTop: 16 },
  
  heroCard: { marginHorizontal: 16, marginBottom: 24, borderRadius: 20 },
  heroTop: { marginBottom: 12 },
  aiBadge: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  aiBadgeText: { color: "#fff", fontSize: 10, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
  heroTitle: { color: "#fff", fontSize: 16, fontFamily: "Inter_600SemiBold", lineHeight: 24, marginBottom: 16 },
  heroBtn: { backgroundColor: "#fff", alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12 },
  heroBtnText: { color: "#111", fontSize: 14, fontFamily: "Inter_700Bold" },

  categoriesContainer: { marginBottom: 20 },
  categoryPill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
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
  whatsappBtn: { backgroundColor: "#25D366", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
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
  otcDisclaimerText: { flex: 1, fontSize: 11, fontFamily: "Inter_400Regular", lineHeight: 16 },
});
