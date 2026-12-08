import { useEffect, useState } from 'react';
import { ArrowRight, Loader2, RefreshCw, Sparkles, UtensilsCrossed } from 'lucide-react';
import { Link } from 'react-router-dom';
import { recommendationsApi } from '../api/recommendations';
import { getErrorMessage } from '../api/client';
import { useCustomerTranslation } from '../i18n/useCustomerTranslation';
import { formatCurrency } from '../i18n/formatters';
import { buildCompactRecommendations } from '../utils/recommendations';

const MODEL_LABEL_KEYS = {
  content_based: 'recommendations.personalizedTitle',
  item_knn: 'recommendations.itemKnnTitle',
  popularity: 'recommendations.popularTitle',
  content_similarity: 'recommendations.contentSimilarityTitle',
};

function normalizeDishCategory(value) {
  return String(value || '')
    .toLocaleLowerCase('vi')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function RecommendationGrid({
  recommendations,
  compact = false,
  horizontalScroll = false,
  t,
  locale,
}) {
  return (
    <div className={horizontalScroll
      ? 'grid auto-cols-[85%] grid-flow-col snap-x snap-mandatory gap-4 overflow-x-auto pb-2 sm:auto-cols-[calc((100%_-_1rem)_/_2)] lg:auto-cols-[calc((100%_-_3rem)_/_4)]'
      : compact ? 'grid grid-cols-1 gap-3' : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4'}>
      {recommendations.map((dish) => (
        <article
          key={dish.dish_id}
          className={`flex min-w-0 gap-3 rounded-2xl border border-slate-200 p-3 transition hover:border-basil-200 hover:shadow-sm ${
            compact ? 'items-center' : 'flex-col'
          } ${horizontalScroll ? 'snap-start' : ''}`}
        >
          <Link
            to={`/dishes/${dish.dish_id}`}
            aria-label={t('recommendations.viewDish', { name: dish.name })}
            className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-50 ${
              compact ? 'h-20 w-24' : 'aspect-[4/3]'
            }`}
          >
            {dish.image_url ? (
              <img
                src={dish.image_url}
                alt={dish.name}
                className="h-full w-full object-cover"
                onError={(event) => { event.currentTarget.style.display = 'none'; }}
              />
            ) : (
              <UtensilsCrossed size={30} className="text-basil-500" aria-hidden="true" />
            )}
          </Link>
          <div className="flex min-w-0 flex-1 flex-col">
            <p className="text-xs font-semibold uppercase tracking-wide text-basil-700">
              {dish.category || t('recommendations.categoryFallback')}
            </p>
            {compact && MODEL_LABEL_KEYS[dish.model_name] && (
              <p className="mt-1 text-[10px] font-medium text-slate-500">
                {t(MODEL_LABEL_KEYS[dish.model_name])}
              </p>
            )}
            <h3 className="mt-1 line-clamp-2 font-display text-base font-semibold text-ink">
              {dish.name}
            </h3>
            <p className="mt-2 font-mono text-sm font-semibold text-ink">
              {formatCurrency(dish.price, locale)}
            </p>
            <Link
              to={`/dishes/${dish.dish_id}`}
              className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-basil-700 hover:text-basil-800"
            >
              {t('recommendations.view')} <ArrowRight size={15} />
            </Link>
          </div>
        </article>
      ))}
    </div>
  );
}

export default function DishRecommendations({
  isCustomer,
  compact = false,
  showItemKnn = true,
  seedDishId,
  excludeDishId,
}) {
  const { t, locale } = useCustomerTranslation();
  const [complementaryRecommendations, setComplementaryRecommendations] = useState([]);
  const [contentBasedRecommendations, setContentBasedRecommendations] = useState([]);
  const [itemKnnRecommendations, setItemKnnRecommendations] = useState([]);
  const [popularRecommendations, setPopularRecommendations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadRecommendations() {
      setLoading(true);
      setError('');
      setComplementaryRecommendations([]);
      setContentBasedRecommendations([]);
      setItemKnnRecommendations([]);
      setPopularRecommendations([]);

      try {
        let contentBasedResponse = null;
        let itemKnnResponse = null;
        let popularResponse;
        if (seedDishId !== undefined && seedDishId !== null) {
          const response = await recommendationsApi.forDish(seedDishId, { limit: 6 });
          if (!Array.isArray(response.data?.recommendations)) {
            throw new Error(t('recommendations.invalidData'));
          }
          if (active) {
            setComplementaryRecommendations(
              response.data.recommendations.filter((dish) => (
                excludeDishId == null || Number(dish.dish_id) !== Number(excludeDishId)
              )).slice(0, 3)
            );
          }
          return;
        }
        if (isCustomer) {
          if (compact) {
            [itemKnnResponse, popularResponse] = await Promise.all([
              recommendationsApi.mine({ model: 'item_knn', limit: 8 }),
              recommendationsApi.list({ model: 'popularity', limit: 16 }),
            ]);
          } else {
            [contentBasedResponse, itemKnnResponse, popularResponse] = await Promise.all([
              recommendationsApi.mine({ model: 'content_based', limit: 8 }),
              showItemKnn
                ? recommendationsApi.mine({ model: 'item_knn', limit: 8 })
                : Promise.resolve(null),
              recommendationsApi.list({ model: 'popularity', limit: 16 }),
            ]);
          }
        } else {
          popularResponse = await recommendationsApi.list({ model: 'popularity', limit: 8 });
        }

        const contentBasedData = contentBasedResponse?.data;
        const itemKnnData = itemKnnResponse?.data;
        const popularData = popularResponse.data;
        if (
          (contentBasedData && !Array.isArray(contentBasedData.recommendations))
          || (itemKnnData && !Array.isArray(itemKnnData.recommendations))
          || !Array.isArray(popularData?.recommendations)
        ) {
          throw new Error(t('recommendations.invalidData'));
        }
        if (active) {
          const isVisibleDish = (dish) => (
            excludeDishId == null || Number(dish.dish_id) !== Number(excludeDishId)
          );
          const contentBased = contentBasedData?.model === 'content_based'
            ? contentBasedData.recommendations
              .filter(isVisibleDish)
              .slice(0, 3)
            : [];
          const contentBasedDishIds = new Set(contentBased.map((dish) => Number(dish.dish_id)));
          const itemKnn = showItemKnn && itemKnnData?.model === 'item_knn'
            ? itemKnnData.recommendations
              .filter(isVisibleDish)
              .filter((dish) => (
                compact || !contentBasedDishIds.has(Number(dish.dish_id))
              ))
              .slice(0, 3)
            : [];
          const personalizedDishIds = new Set([
            ...contentBasedDishIds,
            ...itemKnn.map((dish) => Number(dish.dish_id)),
          ]);
          const popular = popularData.recommendations
            .filter(isVisibleDish)
            .filter((dish) => normalizeDishCategory(dish.category) !== normalizeDishCategory('Nước'))
            .filter((dish) => !personalizedDishIds.has(Number(dish.dish_id)))
            .slice(0, 3);
          setContentBasedRecommendations(contentBased);
          setItemKnnRecommendations(itemKnn);
          setPopularRecommendations(popular);
        }
      } catch (requestError) {
        if (active) setError(getErrorMessage(requestError));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadRecommendations();
    return () => { active = false; };
  }, [compact, excludeDishId, isCustomer, reloadKey, seedDishId, showItemKnn, t]);

  const sidebarRecommendations = seedDishId !== undefined && seedDishId !== null
    ? complementaryRecommendations.slice(0, 3)
    : compact
    ? (isCustomer ? itemKnnRecommendations.slice(0, 3) : popularRecommendations.slice(0, 3))
    : buildCompactRecommendations(
      contentBasedRecommendations,
      itemKnnRecommendations,
      popularRecommendations
    );

  return (
    <section
      aria-labelledby="dish-recommendations-heading"
      className="overflow-hidden rounded-3xl border border-basil-100 bg-white shadow-sm"
    >
      <div className={`flex flex-wrap items-center justify-between gap-3 bg-basil-50 ${
        compact ? 'px-4 py-4' : 'px-5 py-5 sm:px-7'
      }`}>
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-basil-700">
            <Sparkles size={15} aria-hidden="true" />
            {isCustomer ? t('recommendations.forYou') : t('recommendations.popular')}
          </p>
          <h2
            id="dish-recommendations-heading"
            className={`mt-1 font-display font-semibold text-ink ${
              compact ? 'text-lg' : 'text-xl sm:text-2xl'
            }`}
          >
            {seedDishId !== undefined && seedDishId !== null
              ? t('recommendations.complementaryTitle')
              : compact && isCustomer
              ? t('recommendations.itemKnnTitle')
              : t('recommendations.title')}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {loading
              ? t('recommendations.searching')
              : seedDishId !== undefined && seedDishId !== null
                ? t('recommendations.complementarySummary')
              : isCustomer
                ? compact
                  ? t('recommendations.itemKnnSummary')
                  : t('recommendations.personalizedAndPopular')
                : t('recommendations.popularAtRestaurant')}
          </p>
        </div>
        {!isCustomer && (
          <Link
            to="/login"
            className="text-sm font-semibold text-basil-700 hover:text-basil-800"
          >
            {t('recommendations.loginForPersonalized')}
          </Link>
        )}
      </div>

      <div className={compact ? 'p-3 sm:p-4' : 'p-5 sm:p-7'}>
        {loading ? (
          <div className="flex justify-center py-8" role="status" aria-live="polite">
            <Loader2 className="animate-spin text-basil-600" size={24} />
            <span className="sr-only">{t('recommendations.loading')}</span>
          </div>
        ) : error ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-clay-50 p-4 text-sm text-clay-700">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="inline-flex items-center gap-2 font-semibold hover:text-clay-800"
            >
              <RefreshCw size={15} />
              {t('recommendations.retry')}
            </button>
          </div>
        ) : (compact
          ? sidebarRecommendations.length === 0
          : contentBasedRecommendations.length === 0
            && itemKnnRecommendations.length === 0
            && popularRecommendations.length === 0) ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
            {seedDishId !== undefined && seedDishId !== null
              ? t('recommendations.complementaryEmpty')
              : compact && isCustomer
              ? t('recommendations.itemKnnEmpty')
              : t('recommendations.empty')}
          </p>
        ) : compact ? (
          <RecommendationGrid recommendations={sidebarRecommendations} compact t={t} locale={locale} />
        ) : (
          <div className="space-y-7">
            {contentBasedRecommendations.length > 0 && (
              <section aria-labelledby="personalized-recommendations-heading">
                <h3
                  id="personalized-recommendations-heading"
                  className="mb-3 font-display text-lg font-semibold text-ink"
                >
                  {t('recommendations.personalizedTitle')}
                </h3>
                <RecommendationGrid
                  recommendations={contentBasedRecommendations}
                  horizontalScroll
                  t={t}
                  locale={locale}
                />
              </section>
            )}
            {showItemKnn && itemKnnRecommendations.length > 0 && (
              <section aria-labelledby="item-knn-recommendations-heading">
                <h3
                  id="item-knn-recommendations-heading"
                  className="mb-3 font-display text-lg font-semibold text-ink"
                >
                  {t('recommendations.itemKnnTitle')}
                </h3>
                <RecommendationGrid recommendations={itemKnnRecommendations} t={t} locale={locale} />
              </section>
            )}
            {popularRecommendations.length > 0 && (
              <section aria-labelledby="popular-recommendations-heading">
                <h3
                  id="popular-recommendations-heading"
                  className="mb-3 font-display text-lg font-semibold text-ink"
                >
                  {t('recommendations.popularTitle')}
                </h3>
                <RecommendationGrid recommendations={popularRecommendations} t={t} locale={locale} />
              </section>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
