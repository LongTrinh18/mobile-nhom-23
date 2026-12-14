import type { Catalog, Product, ProductVariant, StockRow } from '../types/shop';

const baseProducts: Omit<Product, 'variants'>[] = [
  // NAM & UNISEX
  { id: 'p01', createdAt: '2026-11-06T00:00:00Z', basePriceVnd: 249000, categorySlug: 'ao-thun', audience: 'unisex', name: 'Áo thun cotton cổ tròn', category: 'Áo thun', description: 'Áo thun cổ tròn vải cotton dày vừa, thấm hút mồ hôi, phom dáng cơ bản mặc thoải mái hằng ngày.', priceVnd: 199000 },
  { id: 'p02', createdAt: '2026-11-05T00:00:00Z', basePriceVnd: 499000, categorySlug: 'so-mi', audience: 'men', name: 'Áo sơ mi Oxford dài tay', category: 'Áo sơ mi', description: 'Sơ mi vải Oxford dệt chéo, phom slim ôm nhẹ, hợp đi làm và đi học.', priceVnd: 399000 },
  { id: 'p03', createdAt: '2026-11-04T00:00:00Z', basePriceVnd: 599000, categorySlug: 'quan-jean', audience: 'men', name: 'Quần jean slim fit', category: 'Quần jean', description: 'Quần jean co giãn nhẹ, ống côn vừa, màu xanh wash cổ điển.', priceVnd: 599000 },
  { id: 'p04', createdAt: '2026-11-07T00:00:00Z', basePriceVnd: 799000, categorySlug: 'ao-khoac', audience: 'unisex', name: 'Áo khoác gió chống nắng', category: 'Áo khoác', description: 'Áo khoác mỏng nhẹ chống tia UV, cản gió, có mũ trùm. Gấp gọn bỏ túi được.', priceVnd: 399000 },
  { id: 'p05', createdAt: '2026-11-03T00:00:00Z', basePriceVnd: 499000, categorySlug: 'quan-kaki', audience: 'men', name: 'Quần kaki ống đứng', category: 'Quần kaki', description: 'Quần kaki ống đứng lịch sự, vải dày dặn đứng phom, phù hợp đi làm.', priceVnd: 499000 },

  // NỮ
  { id: 'p06', createdAt: '2026-11-08T00:00:00Z', basePriceVnd: 499000, categorySlug: 'nu-ao-so-mi', audience: 'women', name: 'Áo sơ mi lụa Chiffon nữ', category: 'Áo sơ mi nữ', description: 'Áo sơ mi vải lụa Chiffon mềm rủ, cổ đức thanh lịch, thoáng mát thích hợp mặc công sở.', priceVnd: 399000 },
  { id: 'p07', createdAt: '2026-11-09T00:00:00Z', basePriceVnd: 699000, categorySlug: 'nu-vay-dam', audience: 'women', name: 'Váy đầm xòe cổ V duyên dáng', category: 'Váy & đầm', description: 'Đầm xòe dáng A tôn dáng, vải Rayon mềm mịn co giãn nhẹ, thích hợp dạo phố.', priceVnd: 599000 },

  // TRẺ EM (KIDS)
  { id: 'p08', createdAt: '2026-11-10T00:00:00Z', basePriceVnd: 149000, categorySlug: 'tre-em-ao-thun', audience: 'kids', name: 'Áo thun hoạ tiết hoạt hình Kid', category: 'Áo thun trẻ em', description: 'Áo thun trẻ em chất liệu cotton hữu cơ an toàn cho da bé, thấm hút mồ hôi tốt.', priceVnd: 119000 },
  { id: 'p09', createdAt: '2026-11-11T00:00:00Z', basePriceVnd: 399000, categorySlug: 'tre-em-ao-khoac', audience: 'kids', name: 'Áo khoác phao siêu nhẹ trẻ em', category: 'Áo khoác trẻ em', description: 'Áo khoác phao trẻ em lót bông siêu nhẹ, cản gió giữ ấm tốt, có mũ trùm tiện lợi.', priceVnd: 399000 },

  // EM BÉ (BABY)
  { id: 'p10', createdAt: '2026-11-12T00:00:00Z', basePriceVnd: 129000, categorySlug: 'em-be-bodysuit', audience: 'baby', name: 'Bodysuit cotton mềm mại Baby', category: 'Bodysuit em bé', description: 'Bodysuit em bé chất vải cotton chải kỹ siêu mềm mại, nút bấm đũng dễ thay tã.', priceVnd: 99000 },
];

const matrix = [
  [{ size: 'S', color: 'Đen' }, { size: 'M', color: 'Đen' }, { size: 'L', color: 'Trắng' }],
  [{ size: 'M', color: 'Xanh nhạt' }, { size: 'L', color: 'Xanh nhạt' }],
  [{ size: '30', color: 'Xanh jean' }, { size: '31', color: 'Xanh jean' }, { size: '32', color: 'Xanh jean' }],
  [{ size: 'M', color: 'Xanh navy' }, { size: 'L', color: 'Xanh navy' }],
  [{ size: '30', color: 'Be' }, { size: '32', color: 'Be' }],
  [{ size: 'S', color: 'Trắng lụa' }, { size: 'M', color: 'Hồng thạch' }],
  [{ size: 'S', color: 'Đen huyền' }, { size: 'M', color: 'Xanh navy' }],
  [{ size: '110', color: 'Vàng tươi' }, { size: '120', color: 'Trắng' }],
  [{ size: '110', color: 'Đỏ đô' }, { size: '120', color: 'Xanh navy' }],
  [{ size: '60', color: 'Hồng phấn' }, { size: '70', color: 'Xanh pastel' }],
];

export const mockBranches = [
  { id: 'b01', name: 'Chi nhánh Quận 1', address: '135 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP.HCM', latitude: 10.7743, longitude: 106.7036 },
  { id: 'b02', name: 'Chi nhánh Quận 7', address: '101 Tôn Dật Tiên, Phường Tân Phú, Quận 7, TP.HCM', latitude: 10.7291, longitude: 106.7218 },
  { id: 'b03', name: 'Chi nhánh Thủ Đức', address: '216 Võ Văn Ngân, Phường Bình Thọ, TP. Thủ Đức, TP.HCM', latitude: 10.8504, longitude: 106.7621 },
];

export const mockProducts: Product[] = baseProducts.map((product, productIndex) => ({
  ...product,
  variants: matrix[productIndex].map((v, variantIndex): ProductVariant => ({
    id: `sku-${productIndex + 1}-${variantIndex + 1}`,
    productId: product.id,
    sku: `${product.categorySlug?.toUpperCase() || 'SKU'}-${productIndex + 1}-${variantIndex + 1}`,
    size: v.size,
    color: v.color,
  })),
}));

export const mockStock: StockRow[] = mockProducts.flatMap((product, pi) =>
  product.variants.flatMap((variant, vi) =>
    mockBranches.map((branch, bi) => ({
      skuId: variant.id,
      branchId: branch.id,
      quantity: (pi === 2 && vi === 1 && bi === 0) ? 0 : (pi + vi * 2 + bi * 3) % 9 + 5,
    })),
  ),
);

export const mockCatalog: Catalog = {
  source: 'mock',
  products: mockProducts,
  branches: mockBranches,
  stock: mockStock,
};
