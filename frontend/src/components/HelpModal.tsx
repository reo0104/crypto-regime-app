"use client";

import React, { useEffect } from "react";
import {
  BookOpen,
  GitMerge,
  Layers,
  MousePointerClick,
  Sparkles,
  Tag,
  X,
} from "lucide-react";

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function HelpModal({ open, onClose }: HelpModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-5 py-4 backdrop-blur">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/20 text-amber-400 ring-1 ring-amber-500/40">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="help-modal-title"
                className="text-base font-bold text-slate-100"
              >
                使い方ガイド（仮想通貨版）
              </h2>
              <p className="text-xs text-slate-400">
                HUE 仮想通貨レジーム自動色分けチャートの見方と操作方法
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ヘルプを閉じる"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5 text-sm leading-relaxed text-slate-300">
          <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-300">
              <Layers className="h-4 w-4" />
              1. 背景色分け（相場レジーム）の見方
            </h3>
            <p className="text-xs text-slate-300">
              時系列セグメンテーション <strong>HUE (tshue)</strong> が、24時間365日動く仮想通貨のリターン・ボラティリティ・出来高から相場環境を自動分割し、ローソク足チャートの背景を状態（
              <code className="rounded bg-slate-800 px-1 py-0.5 text-amber-300">
                State 0, 1, 2...
              </code>
              ）ごとに色分けします。
            </p>
            <ul className="mt-2.5 list-disc space-y-1 pl-5 text-xs text-slate-400">
              <li>
                <strong className="text-slate-200">同じ色の背景帯</strong>
                は、過去に似た地合い（レンジ・上昇トレンド・高ボラ局面など）が出現したことを示します。
              </li>
              <li>
                色や State 番号の意味は銘柄・期間・特徴量セットごとに毎回再計算されるため、条件を変えると別状態になります。
              </li>
            </ul>
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-sky-300">
                <Sparkles className="h-4 w-4" />
                2. 特徴量セットの違い
              </h3>
              <dl className="space-y-2 text-xs">
                <div>
                  <dt className="font-semibold text-slate-200">標準</dt>
                  <dd className="text-slate-400">
                    対数リターン・14期間ボラティリティ・20期間相対出来高を使用。ボラティリティや出来高変化を捉えます。
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-200">トレンド重視</dt>
                  <dd className="text-slate-400">
                    上記に「25期間移動平均乖離率」を追加。強気・弱気トレンドの局面差をより反映します。
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <MousePointerClick className="h-4 w-4" />
                3. シンボル入力・一括確認
              </h3>
              <ul className="space-y-1.5 text-xs text-slate-400">
                <li>
                  <strong className="text-slate-200">自動補完:</strong>{" "}
                  <code className="rounded bg-slate-800 px-1 text-slate-200">
                    BTC
                  </code>{" "}
                  や{" "}
                  <code className="rounded bg-slate-800 px-1 text-slate-200">
                    ETH/USDT
                  </code>{" "}
                  は自動で{" "}
                  <code className="rounded bg-slate-800 px-1 text-amber-300">
                    -USD
                  </code>{" "}
                  へ変換。円建ては{" "}
                  <code className="rounded bg-slate-800 px-1 text-slate-200">
                    BTC-JPY
                  </code>{" "}
                  と入力します。
                </li>
                <li>
                  <strong className="text-slate-200">一括確認タブ:</strong>{" "}
                  最大10銘柄を一括比較でき、行クリックで単銘柄チャートへ遷移します。URLパラメータ（
                  <code className="rounded bg-slate-800 px-1 text-slate-200">
                    ?mode=batch&amp;symbols=BTC,ETH,SOL
                  </code>
                  ）にも対応しています。
                </li>
              </ul>
            </div>
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-purple-300">
              <GitMerge className="h-4 w-4" />
              4. 統計表のカスタマイズ（ラベル編集・状態マージ）
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-start gap-2.5 text-xs">
                <Tag className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <p className="font-semibold text-slate-200">
                    カスタムラベル編集
                  </p>
                  <p className="mt-0.5 text-slate-400">
                    表の入力欄に「静かなレンジ」「バブル上昇」などを入力すると、チャート凡例・転換点マーカー・直近カードへ即時反映されます。
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 text-xs">
                <GitMerge className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <p className="font-semibold text-slate-200">
                    2状態の統合（マージ）
                  </p>
                  <p className="mt-0.5 text-slate-400">
                    細かく分かれすぎた2状態にチェックを入れて統合すると統計を再集計できます。いつでもリセット可能です。
                  </p>
                </div>
              </div>
            </div>
          </section>

          <p className="text-[11px] text-slate-500">
            ※ 本アプリは統計的な時系列セグメンテーションによる可視化ツールであり、特定の暗号資産の売買を推奨するものではありません。
          </p>
        </div>

        <div className="flex justify-end border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-400"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
